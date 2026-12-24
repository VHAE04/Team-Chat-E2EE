// @vitest-environment jsdom
/** The content script as src/content/index.ts wires it: which box may send in which chat. */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { byRef, shadowRootOf } from '../../../src/content/ui/dom';
import { describeError } from '../../../src/shared/errors';
import { STATE_CHANGED } from '../../../src/shared/rpc';
import type { ConversationSettings } from '../../../src/shared/types';
import { ANN, BOB, buildFooter, message, showChat } from '../teams/fixture';
import { listenLikeThePage } from './page';

const ID = 'extension-id';
const runtime = {
  id: ID as string | undefined,
  sendMessage: vi.fn(),
  onMessage: { addListener: (listener: Listener) => void (hear = listener) },
};
type Listener = (message: unknown, sender: { id: string }) => void;
let hear: Listener;
let conversations: ConversationSettings[] = [];
/** Answers the first question for the settings, which the script asks as soon as it runs. */
let answerFirst: () => void;

const state = () => ({ ok: true, value: { identity: null, conversations } });

/** Protects exactly these chats, as if the user had switched them in the popup. */
async function protect(...ids: string[]): Promise<void> {
  conversations = ids.map((id) => ({ id, title: id, enabled: true, recipients: [], updatedAt: 1 }));
  const before = runtime.sendMessage.mock.calls.length;
  hear({ type: STATE_CHANGED }, { id: ID });
  await vi.waitFor(() => expect(runtime.sendMessage.mock.calls.length).toBeGreaterThan(before));
  await new Promise((resolve) => setTimeout(resolve));
}

/** Does a real page script still get the event? */
function reachesPage(target: Element, event: Event): boolean {
  const page = listenLikeThePage([event.type], target);
  target.dispatchEvent(event);
  page.stop();
  return page.seen.length > 0;
}
const enter = (editor: Element) =>
  reachesPage(editor, new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, composed: true }));
const click = (button: Element) => reachesPage(button, new MouseEvent('click', { bubbles: true, cancelable: true, composed: true }));

function notice(): string | null {
  const host = document.querySelector('tce-toast');
  return host && byRef(shadowRootOf(host)!, 'toast-text').textContent;
}

beforeAll(async () => {
  vi.stubGlobal('chrome', { runtime });
  runtime.sendMessage.mockImplementationOnce(() => new Promise((resolve) => (answerFirst = () => resolve(state()))));
  runtime.sendMessage.mockImplementation(() => Promise.resolve(state()));
  await import('../../../src/content/index');
});

beforeEach(() => {
  runtime.id = ID;
  runtime.sendMessage.mockImplementation(() => Promise.resolve(state()));
});
afterEach(() => document.querySelector('tce-toast')?.remove());

describe('the content script', () => {
  it('lets nothing out until it knows the settings', async () => {
    const { editor, button } = showChat(ANN);
    expect([enter(editor), click(button)]).toEqual([false, false]);
    answerFirst();
    await vi.waitFor(() => expect(enter(editor)).toBe(true));
    expect(click(button)).toBe(true);
  });

  it('blocks both ways of sending in a protected chat, and only there', async () => {
    await protect(ANN);
    const ann = showChat(ANN);
    expect([enter(ann.editor), click(ann.button)]).toEqual([false, false]);
    const bob = showChat(BOB);
    expect([enter(bob.editor), click(bob.button)]).toEqual([true, true]);
  });

  it('guards a second box that belongs to a protected chat', async () => {
    await protect(BOB);
    const { editor } = showChat(ANN);
    const second = buildFooter(BOB);
    document.body.append(second.footer);
    expect([enter(second.editor), click(second.button)]).toEqual([false, false]);
    expect(notice()).toContain('đang bật mã hoá');
    expect(enter(editor)).toBe(true);
  });

  it('keeps the text of sent messages from being edited in a protected chat', async () => {
    const drop = (editor: Element) => reachesPage(editor, new Event('drop', { bubbles: true, cancelable: true }));
    const editBox = (chat: string): Element => {
      const { list, editor } = showChat(chat);
      const bubble = message('1', '');
      const copy = editor.cloneNode(true) as Element;
      bubble.firstElementChild?.append(copy);
      list.append(bubble);
      return copy;
    };
    await protect(ANN);
    expect(drop(editBox(ANN))).toBe(false);
    expect(notice()).toContain('sửa tin ở đây');
    expect(drop(editBox(BOB))).toBe(true);
  });

  it('blocks every chat and asks for F5 once the extension was reloaded or removed', async () => {
    await protect();
    const { editor, button } = showChat(ANN);
    expect(enter(editor)).toBe(true);
    runtime.id = undefined;
    expect(enter(editor)).toBe(false);
    expect(notice()).toBe(describeError('EXTENSION_RELOADED'));
    expect(notice()).toContain('F5');
    expect(click(button)).toBe(false);
  });
});
