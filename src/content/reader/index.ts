import { AppError, type ErrorCode } from '../../shared/errors';
import { canonicalWire, parseWire, type ParsedWire } from '../../shared/wire';
import type { Backend, ConversationStatus, MessageReader, SettingsView } from '../contracts';
import { SEL } from '../teams/selectors';
import { createHost, h } from '../ui/dom';
import { syncTheme } from '../ui/theme';
import { failureView, pendingView, textView } from './cipher-view';
import { createEndKeeper } from './end-keeper';
import { createKeyCard, type InspectedKey, type KeyCard } from './key-card';
import { bubbleOf, findContents, HOST_TAG, isBeingEdited, locateText, markedText, textBesideWire } from './locate';
import { createResultCache, type Result } from './result-cache';
import { MESSAGE_CSS } from './styles';

export interface MessageReaderDeps {
  backend: Backend;
  settings: SettingsView;
  conversation: () => ConversationStatus;
  doc: Document;
  /** Decides whether a click that accepts a key came from the user. Default: event.isTrusted. */
  isUserEvent?: (event: Event) => boolean;
}

const HIDDEN_ATTR = 'data-tce-hidden';
const BARE_ATTR = 'data-tce-bare';
const FRAME_ATTR = 'data-tce-frame';

type Frame = 'pending' | 'ok' | 'error' | 'key';

/** One message on screen that is ours. It never changes to another text: a new one replaces it. */
interface Entry {
  readonly content: Element;
  /** The message's text as Teams shows it, with what Teams writes around code. */
  text: string;
  /** The one spelling of what is in it; the text itself when there is nothing to read. */
  readonly wire: string;
  readonly kind: ParsedWire['kind'];
  readonly host: HTMLElement;
  readonly root: ShadowRoot;
  view: HTMLElement | null;
  card: KeyCard | null;
  frame: Frame;
  /** The element that carries the frame. */
  framed: Element;
  hidden: Set<Element>;
  bare: Set<Element>;
  failed: ErrorCode | null;
  released: boolean;
}

export function createMessageReader(deps: MessageReaderDeps): MessageReader {
  const { backend, settings, conversation } = deps;
  const isUserEvent = deps.isUserEvent ?? ((event: Event) => event.isTrusted);

  const entries = new WeakMap<Element, Entry>();
  /** The same entries, to go through; those that left the page are released by the next scan. */
  const live = new Set<Entry>();

  const keepAtEnd = createEndKeeper();
  const texts = createResultCache<string>(async (wire) => (await backend.call('message.decrypt', { wire })).text);
  const keys = createResultCache<InspectedKey>(async (wire) => {
    const [key, ...more] = (await backend.call('publicKey.inspect', { text: wire })).keys;
    if (!key || more.length > 0) throw new AppError('CORRUPT');
    return key;
  });

  let destroyed = false;
  let identity = settings.identity?.fingerprint ?? null;
  const unsubscribe = settings.subscribe(() => {
    const previous = identity;
    identity = settings.identity?.fingerprint ?? null;
    updateCards(conversation());
    if (identity !== null && identity !== previous) retry();
  });

  function scan(root: Element | Document): void {
    if (destroyed || !root.isConnected) return;
    for (const entry of live) if (!entry.content.isConnected) release(entry);
    for (const content of findContents(root)) check(content);
  }

  function check(content: Element): void {
    const known = entries.get(content);
    const text = markedText(content);
    if (text === null || isBeingEdited(content)) {
      if (known) release(known);
      return;
    }
    if (known?.text === text) {
      place(known);
      return;
    }
    const parsed = parseWire(text);
    const wire = !parsed || parsed.kind === 'unknown' ? text : canonicalWire(parsed);
    if (known?.wire === wire) {
      // Teams has only changed something around the code, such as the name of its language.
      known.text = text;
      place(known);
      noteTextBeside(known);
      return;
    }
    if (known) release(known);
    if (parsed) create(content, text, wire, parsed.kind);
  }

  function create(content: Element, text: string, wire: string, kind: ParsedWire['kind']): void {
    const { host, root } = createHost(HOST_TAG, MESSAGE_CSS);
    // Teams moves the focus through the message list with these keys; on our buttons they mean a click.
    host.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
    });
    const entry: Entry = {
      content,
      text,
      wire,
      kind,
      host,
      root,
      view: null,
      card: null,
      frame: 'pending',
      framed: bubbleOf(content) ?? content,
      hidden: new Set(),
      bare: new Set(),
      failed: null,
      released: false,
    };
    entries.set(content, entry);
    live.add(entry);
    keepAtEnd(content);
    place(entry);
    syncTheme(host, entry.framed);
    noteTextBeside(entry);
    if (kind === 'unknown') showFailure(entry, 'NO_CODE');
    else request(entry);
  }

  /** Puts the host and the attributes where they belong, and changes nothing when they already are. */
  function place(entry: Entry): void {
    const { content, host } = entry;
    const text = locateText(content);
    if (!text) return;
    entry.hidden = moveAttribute(HIDDEN_ATTR, entry.hidden, text.hide);
    entry.bare = moveAttribute(BARE_ATTR, entry.bare, text.bare);
    if (host.previousSibling !== text.last) text.last.after(host);

    const framed = bubbleOf(content) ?? content;
    if (framed !== entry.framed) entry.framed.removeAttribute(FRAME_ATTR);
    entry.framed = framed;
    if (framed.getAttribute(FRAME_ATTR) !== entry.frame) framed.setAttribute(FRAME_ATTR, entry.frame);
  }

  /** Text beside the encrypted one is hidden with it; the reader sees it here, marked as what it is. */
  function noteTextBeside({ content, root, wire, kind }: Entry): void {
    const place = kind === 'unknown' ? null : locateText(content);
    const beside = place ? textBesideWire(place, wire) : '';
    root.querySelector('.beside')?.remove();
    if (!beside) return;
    root.appendChild(h('div', { class: 'beside', ref: 'beside', text: `Phần không mã hoá trong tin này: ${beside}` }));
  }

  function release(entry: Entry): void {
    entry.released = true;
    live.delete(entry);
    entries.delete(entry.content);
    entry.host.remove();
    moveAttribute(HIDDEN_ATTR, entry.hidden, new Set());
    moveAttribute(BARE_ATTR, entry.bare, new Set());
    entry.framed.removeAttribute(FRAME_ATTR);
  }

  function show(entry: Entry, view: HTMLElement, frame: Frame): void {
    keepAtEnd(entry.content);
    if (entry.view) entry.view.replaceWith(view);
    // Above a note about text that is not encrypted.
    else entry.root.insertBefore(view, entry.root.querySelector('.beside'));
    entry.view = view;
    entry.frame = frame;
    if (entry.framed.getAttribute(FRAME_ATTR) !== frame) entry.framed.setAttribute(FRAME_ATTR, frame);
  }

  function showFailure(entry: Entry, code: ErrorCode): void {
    // Trying again with the same outcome must not close the raw text the user opened.
    if (entry.failed === code) return;
    entry.failed = code;
    const label = entry.kind === 'public-key' ? '🔑 Không đọc được public key' : '🔒 Không giải mã được';
    show(entry, failureView(label, code, entry.wire, () => keepAtEnd(entry.content)), 'error');
  }

  function request(entry: Entry): void {
    if (entry.kind === 'public-key') {
      follow(entry, keys.peek(entry.wire), () => keys.load(entry.wire), (key) => {
        const sentByUser = entry.content.closest(SEL.ownMessage) !== null;
        const beforeResize = (): void => keepAtEnd(entry.content);
        entry.card = createKeyCard(key, entry.wire, { backend, settings, conversation, isUserEvent, sentByUser, beforeResize });
        show(entry, entry.card.element, 'key');
      });
    } else {
      follow(entry, texts.peek(entry.wire), () => texts.load(entry.wire), (text) => show(entry, textView(text), 'ok'));
    }
  }

  function follow<T>(
    entry: Entry,
    known: Result<T> | null,
    load: () => Promise<Result<T>>,
    onValue: (value: T) => void,
  ): void {
    const settle = (result: Result<T>): void => {
      // The element may hold another message by now.
      if (entry.released) return;
      if (!result.ok) {
        showFailure(entry, result.code);
        return;
      }
      entry.failed = null;
      onValue(result.value);
    };
    if (known) {
      settle(known);
      return;
    }
    if (!entry.view) show(entry, pendingView(), 'pending');
    void load().then(settle);
  }

  function retry(): void {
    if (destroyed) return;
    texts.forgetFailures();
    keys.forgetFailures();
    for (const entry of live) if (entry.failed && entry.kind !== 'unknown') request(entry);
  }

  function updateCards(chat: ConversationStatus): void {
    for (const entry of live) entry.card?.update(chat);
  }

  function update(chat: ConversationStatus): void {
    if (destroyed) return;
    updateCards(chat);
    followTheme();
  }

  /** Teams can change between light and dark at any time. One message tells whether it has. */
  function followTheme(): void {
    const shown = [...live].filter((entry) => entry.content.isConnected);
    const [first, ...others] = shown;
    if (!first) return;
    const before = first.host.getAttribute('data-theme');
    syncTheme(first.host, first.framed);
    if (first.host.getAttribute('data-theme') === before) return;
    for (const { host, framed } of others) syncTheme(host, framed);
  }

  function destroy(): void {
    destroyed = true;
    unsubscribe();
    for (const entry of live) release(entry);
    texts.clear();
    keys.clear();
  }

  return { scan, retry, update, destroy };
}

/** Takes the attribute off elements that are no longer in `next` and puts it on those that lack it. */
function moveAttribute(name: string, previous: ReadonlySet<Element>, next: Set<Element>): Set<Element> {
  for (const element of previous) if (!next.has(element)) element.removeAttribute(name);
  for (const element of next) if (!element.hasAttribute(name)) element.setAttribute(name, '');
  return next;
}
