/** The server behind the stand-in page. It lives in the test process and is shared by several browsers. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Route } from 'playwright-core';
import { SELF_CHAT_ID, TEAMS_ORIGINS } from '../../../src/shared/constants';
import { wireLines } from '../../../src/shared/wire';
import { storedCodeBlock, type DraftPost, type MessagePost, type MockChatType, type MockMessage, type MockState } from '../mock/protocol';
import { ARTIFACTS } from './paths';

interface ServerMessage extends Omit<MockMessage, 'mine'> {
  text: string;
}

interface ServerChat {
  id: string;
  type: MockChatType;
  title: string;
  members: string[];
  messages: ServerMessage[];
  drafts: Map<string, string>;
}

/** Something a page posted, as Teams' servers would have seen it. */
export interface Posted {
  kind: 'message' | 'draft';
  user: string;
  chatId: string;
  html: string;
  text: string;
}

export interface PostOptions {
  quote?: { author: string; text: string };
  copilotLayer?: boolean;
}

/** Close to Teams' own policy where it matters here: no inline script, no other origin. */
const CSP =
  "default-src 'self'; script-src 'self'; connect-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'self'";

const FIRST_MID = 1_780_000_000_000;

export function escapeHtml(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

export function paragraph(text: string): string {
  return `<p>${escapeHtml(text).replaceAll('\n', '<br>')}</p>`;
}

let codeBlocks = 0;

/** The body of a message of this extension, as Teams stores it: the marker, then a code block. */
export function wireHtml(wire: string): string {
  const { marker, code } = wireLines(wire);
  const uuid = `00000000-0000-4000-8000-${String(++codeBlocks).padStart(12, '0')}`;
  return paragraph(marker) + (code && storedCodeBlock(escapeHtml(code), uuid));
}

/** The visible text of a message body, one line per paragraph or code block. */
export function textOf(html: string): string {
  return html
    .replace(/<p [^>]*CodeBlockEditor[^>]*><\/p>/g, '')
    .replace(/<br\s*\/?>|<\/(?:p|pre)>\s*<(?:p|pre)[^>]*>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replaceAll('&nbsp;', ' ')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&amp;', '&');
}

export class FakeTeams {
  /** Every message and draft posted by a page, oldest first. */
  readonly posted: Posted[] = [];
  /** Address and body of every request a page made, for searches for leaked text. */
  readonly traffic: string[] = [];
  /** Requests to anywhere else; they were refused. */
  readonly blocked: string[] = [];
  /** Where the stand-in is served. */
  readonly origins = new Set(TEAMS_ORIGINS);
  private readonly chats: ServerChat[] = [];
  private readonly aliases: Record<string, string> = {};
  private version = 1;
  private lastMid = FIRST_MID;
  private lastGuid = 0;

  /** The 1:1 chat of two users; created on first use. */
  direct(a: string, b: string): string {
    const found = this.chats.find((chat) => chat.type === 'direct' && chat.members.includes(a) && chat.members.includes(b));
    return found?.id ?? this.addChat(this.directId(), 'direct', '', [a, b]);
  }

  /** A 1:1 chat of two personal accounts. */
  personal(a: string, b: string): string {
    return this.addChat(`19:uni01_${this.hex(this.lastGuid++, 32)}@thread.v2`, 'direct', '', [a, b]);
  }

  group(title: string, members: string[]): string {
    return this.addChat(`19:${this.hex(this.lastGuid++, 32)}@thread.v2`, 'group', title, members);
  }

  notes(user: string): string {
    if (!this.find(SELF_CHAT_ID, user)) this.addChat(SELF_CHAT_ID, 'self', `${user} (You)`, [user]);
    return SELF_CHAT_ID;
  }

  /** A chat that gets its real id with the first message. */
  preview(owner: string, other: string): string {
    return this.addChat(`19:preview-${this.guid(this.lastGuid++)}`, 'preview', other, [owner]);
  }

  /** Adds a message without a browser; returns its id. */
  post(chatId: string, author: string, text: string, options: PostOptions = {}): string {
    return this.postHtml(chatId, author, paragraph(text), options);
  }

  /** Adds a message of this extension in the form in which it sends them. */
  postWire(chatId: string, author: string, wire: string, options: PostOptions = {}): string {
    return this.postHtml(chatId, author, wireHtml(wire), options);
  }

  postHtml(chatId: string, author: string, html: string, options: PostOptions = {}): string {
    return this.addMessage(this.chat(chatId, author), author, html, [], options);
  }

  edit(mid: string, text: string): void {
    this.editHtml(mid, paragraph(text));
  }

  editHtml(mid: string, html: string): void {
    const message = this.chats.flatMap((chat) => chat.messages).find((entry) => entry.mid === mid);
    if (!message) throw new Error('No such message');
    Object.assign(message, { html, text: textOf(html), edited: true });
    this.version++;
  }

  /** Texts of a chat's messages, oldest first. */
  texts(chatId: string, member?: string): string[] {
    return this.chat(chatId, member).messages.map((message) => message.text);
  }

  mids(chatId: string, member?: string): string[] {
    return this.chat(chatId, member).messages.map((message) => message.mid);
  }

  draft(chatId: string, user: string): string {
    return textOf(this.chat(chatId, user).drafts.get(user) ?? '');
  }

  messagesPosted(): Posted[] {
    return this.posted.filter((entry) => entry.kind === 'message');
  }

  draftsPosted(): Posted[] {
    return this.posted.filter((entry) => entry.kind === 'draft');
  }

  /** Answers one request of `user`'s browser. Nothing is ever passed on to the network. */
  async handle(user: string, route: Route): Promise<void> {
    const request = route.request();
    const url = new URL(request.url());
    if (!this.origins.has(url.origin)) {
      this.blocked.push(request.url());
      return route.abort('blockedbyclient');
    }
    this.traffic.push(`${decodeURIComponent(url.pathname + url.search)} ${request.postData() ?? ''}`);
    switch (`${request.method()} ${url.pathname}`) {
      case 'GET /':
        return route.fulfill({
          contentType: 'text/html; charset=utf-8',
          headers: { 'content-security-policy': CSP },
          body: readFileSync(join(ARTIFACTS, 'index.html')),
        });
      case 'GET /mock.js':
        return route.fulfill({ contentType: 'text/javascript; charset=utf-8', path: join(ARTIFACTS, 'mock.js') });
      case 'GET /api/state':
        if (Number(url.searchParams.get('v')) === this.version) return route.fulfill({ status: 204 });
        return route.fulfill({ json: this.stateFor(user) });
      case 'POST /api/drafts':
        this.receiveDraft(user, request.postDataJSON() as DraftPost);
        return route.fulfill({ status: 204 });
      case 'POST /api/messages':
        this.receiveMessage(user, request.postDataJSON() as MessagePost);
        return route.fulfill({ status: 204 });
      default:
        return route.fulfill({ status: 204 });
    }
  }

  private receiveDraft(user: string, { chatId, html }: DraftPost): void {
    this.posted.push({ kind: 'draft', user, chatId, html, text: textOf(html) });
    this.chat(chatId, user).drafts.set(user, html);
  }

  private receiveMessage(user: string, { chatId, html, files }: MessagePost): void {
    this.posted.push({ kind: 'message', user, chatId, html, text: textOf(html) });
    const chat = this.chat(chatId, user);
    if (chat.type === 'preview') {
      const id = this.directId();
      this.aliases[chat.id] = id;
      Object.assign(chat, { id, type: 'direct', members: [user, chat.title] });
    }
    this.addMessage(chat, user, html, files, {});
  }

  private stateFor(user: string): MockState {
    const mine = this.chats.filter((chat) => chat.members.includes(user));
    return {
      version: this.version,
      me: user,
      chats: mine.map(({ id, type, title, members }) => ({
        id,
        type,
        title: type === 'direct' ? (members.find((member) => member !== user) ?? '') : title,
      })),
      messages: Object.fromEntries(
        mine.map((chat) => [chat.id, chat.messages.map(({ text: _text, ...rest }) => ({ ...rest, mine: rest.author === user }))]),
      ),
      drafts: Object.fromEntries(mine.map((chat) => [chat.id, chat.drafts.get(user) ?? ''])),
      aliases: this.aliases,
    };
  }

  private addMessage(chat: ServerChat, author: string, html: string, files: string[], options: PostOptions): string {
    const mid = String(++this.lastMid);
    chat.messages.push({
      mid,
      author,
      html,
      text: textOf(html),
      files,
      edited: false,
      time: new Date(Number(mid)).toISOString(),
      quote: options.quote ?? null,
      copilotLayer: options.copilotLayer ?? chat.messages.length % 2 === 1,
    });
    this.version++;
    return mid;
  }

  private addChat(id: string, type: MockChatType, title: string, members: string[]): string {
    this.chats.push({ id, type, title, members, messages: [], drafts: new Map() });
    this.version++;
    return id;
  }

  private find(id: string, member?: string): ServerChat | undefined {
    const real = this.aliases[id] ?? id;
    return this.chats.find((chat) => chat.id === real && (member === undefined || chat.members.includes(member)));
  }

  private chat(id: string, member?: string): ServerChat {
    const chat = this.find(id, member);
    if (!chat) throw new Error('No such chat for this user');
    return chat;
  }

  private directId(): string {
    return `19:${this.guid(this.lastGuid++)}_${this.guid(this.lastGuid++)}@unq.gbl.spaces`;
  }

  private guid(seed: number): string {
    return `${this.hex(seed, 8)}-1111-4222-8333-${this.hex(seed, 12)}`;
  }

  private hex(seed: number, length: number): string {
    return (seed + 0xa1).toString(16).padStart(length, '0');
  }
}
