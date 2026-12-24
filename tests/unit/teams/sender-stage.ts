/** Teams' page with a fake editor and virtual time, for the tests of the sender. */
import { afterEach, beforeEach, vi } from 'vitest';
import { installBridge } from '../../../src/bridge/bridge';
import type { WireSender } from '../../../src/content/contracts';
import { readComposerText } from '../../../src/content/teams/composer-text';
import { createEditorBridge, type EditorBridge } from '../../../src/content/teams/editor-bridge';
import { createTeamsPage } from '../../../src/content/teams/page';
import { createWireSender } from '../../../src/content/teams/sender';
import { h } from '../../../src/content/ui/dom';
import type { ErrorCode } from '../../../src/shared/errors';
import { wireLines } from '../../../src/shared/wire';
import { attachFakeEditor, encode, type FakeEditor } from '../bridge/fake-editor';
import { ANN, BOB, buildFooter, showChat, type Chat } from './fixture';

const paragraph = (text: string): string => `<p>${encode(text)}</p>`;
/** What the editor holds with `wire` in it as plain text, and with its second line in a code block. */
export const asText = (wire: string): string => wire.split('\n').map(paragraph).join('');
export const asCode = (wire: string): string => {
  const { marker, code } = wireLines(wire);
  return `${paragraph(marker)}<pre><code>${encode(code)}</code></pre>`;
};

/** How the editor takes in what is pasted; it always replaces all it holds. */
export interface PasteOptions {
  /** Milliseconds until it does so. */
  delay?: number;
  /** Whether it knows code blocks. */
  code?: boolean;
  /** Whether it ignores a paste while it does not have the focus. */
  needsFocus?: boolean;
}

export const allow = vi.fn((action: () => void) => action());

/** What a test may change. */
export const world = {
  /** What Teams does with a click on its send button. */
  onSend: (): void => undefined,
  /** Whether the user wants the code block. */
  codeBlock: true,
  /** Null when pastes are ignored. */
  paste: {} as PasteOptions | null,
};

export let chat: Chat;
export let editor: FakeEditor;
export let sender: WireSender;
/** Text of the box at each click that got through, and what the editor held then. */
export let clicks: string[];
export let sent: string[];
/** The best kind of data in each paste, and whether the box had the focus. */
export let pastes: { kind: 'html' | 'text'; focused: boolean }[];
export let clock: number;
let timers: { at: number; run: () => void }[];

export const after = (ms: number, run: () => void): void => void timers.push({ at: clock + ms, run });
/** Drops everything that was planned. */
export const forgetTimers = (): void => void (timers = []);

/** Virtual time: a wait takes no real time, and what was planned for it happens before it ends. */
async function wait(ms: number): Promise<void> {
  clock += ms;
  const due = timers.filter((timer) => timer.at <= clock);
  timers = timers.filter((timer) => timer.at > clock);
  for (const timer of due) timer.run();
}

export function makeSender(bridge: EditorBridge = createEditorBridge(document)): WireSender {
  const page = createTeamsPage({ doc: document, win: window, bridge });
  return createWireSender({ page, bridge, allow, useCodeBlock: () => world.codeBlock, wait, now: () => clock });
}

const no = (): boolean => false;
export const deadBridge = (): EditorBridge => ({ probe: no, stash: no, write: no, clear: no, restore: no });

export const editorOf = (box: HTMLElement): FakeEditor => (box as unknown as { ckeditorInstance: FakeEditor }).ckeditorInstance;

/** An editor that undoes everything its API is told to write. */
export const freezeEditor = (): void => void (editor = attachFakeEditor(chat.editor, { frozen: true }));

/** jsdom has neither of these. */
class FakeDataTransfer {
  private readonly data = new Map<string, string>();
  setData = (type: string, value: string): void => void this.data.set(type, value);
  getData = (type: string): string => this.data.get(type) ?? '';
}
class FakeClipboardEvent extends Event {
  readonly clipboardData: FakeDataTransfer;
  constructor(type: string, init: EventInit & { clipboardData: FakeDataTransfer }) {
    super(type, init);
    this.clipboardData = init.clipboardData;
  }
}

function onPaste(event: Event): void {
  const box = event.currentTarget as HTMLElement;
  const { clipboardData } = event as unknown as FakeClipboardEvent;
  const html = clipboardData.getData('text/html');
  const focused = document.activeElement === box;
  pastes.push({ kind: html ? 'html' : 'text', focused });
  if (!world.paste) return;
  const { delay = 0, code = true, needsFocus = false } = world.paste;
  if (needsFocus && !focused) return;
  const content = html && code ? html : asText(clipboardData.getData('text/plain'));
  const write = (): void => editorOf(box).setData(content);
  if (delay) after(delay, write);
  else write();
}

function listen(button: HTMLButtonElement, box: HTMLElement): void {
  box.addEventListener('paste', onPaste);
  button.addEventListener('click', () => {
    clicks.push(readComposerText(box));
    sent.push(editorOf(box).getData());
    world.onSend();
  });
}

/** Teams puts a new box, with a new editor, in the place of the one that is there. */
export function replaceBox(): FakeEditor {
  const fresh = buildFooter(ANN);
  const next = attachFakeEditor(fresh.editor);
  listen(fresh.button, fresh.editor);
  document.querySelector('[data-tid="chat-pane-compose-message-footer"]')?.replaceWith(fresh.footer);
  return next;
}

/** The page as it is after the user has clicked Bob in the list of chats. */
export function openBob(): void {
  chat.button.setAttribute('data-track-thread-id', BOB);
  chat.header.id = `chat-header-${BOB}`;
  chat.tab.setAttribute('value', BOB);
}

export function attachFile(): void {
  chat.footer.append(h('div', { attrs: { 'data-tid': 'file-well' } }, h('div', { attrs: { role: 'group' } })));
}

export async function failure(result: Promise<void>): Promise<ErrorCode | 'sent'> {
  return result.then(() => 'sent' as const, (error: { code: ErrorCode }) => error.code);
}

/** Sets everything up before each test: Ann's chat, an empty box, and an editor that knows code blocks. */
export function useStage(): void {
  let stopBridge: () => void;
  beforeEach(() => {
    vi.stubGlobal('DataTransfer', FakeDataTransfer);
    vi.stubGlobal('ClipboardEvent', FakeClipboardEvent);
    allow.mockClear();
    [clicks, sent, pastes, timers, clock] = [[], [], [], [], 0];
    chat = showChat(ANN);
    editor = attachFakeEditor(chat.editor);
    Object.assign(world, { onSend: () => editor.setData(''), codeBlock: true, paste: {} });
    listen(chat.button, chat.editor);
    stopBridge = installBridge(document);
    sender = makeSender();
  });
  afterEach(() => {
    stopBridge();
    vi.unstubAllGlobals();
  });
}
