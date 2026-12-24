import { AppError, type ErrorCode } from '../../shared/errors';
import { containsMarker, normalizeWireText, startsWithMarker, wireLines } from '../../shared/wire';
import type { ComposerHandle, SendGuard, TeamsPage, WireSender } from '../contracts';
import { codeBlockHtml, pasteAtCaret, pasteOver } from './dom-edit';
import type { EditorBridge } from './editor-bridge';
import { SEL } from './selectors';

export interface WireSenderDeps {
  page: TeamsPage;
  bridge: EditorBridge;
  allow: SendGuard['allow'];
  /** Whether the encrypted text should go into a code block, where Teams offers to copy it. */
  useCodeBlock(): boolean;
  /** Resolves after `ms` milliseconds. */
  wait(ms: number): Promise<void>;
  now?(): number;
}

const POLL_MS = 100;
/** Time for Teams to take over the new text before the first click. */
const SETTLE_MS = 100;
/** A paste may be handled after the event returns. */
const PASTE_CHECKS = 5;
const CODE_CHECKS = 3;
/** A paste that came too late is worth another try with the next message, but not with every one. */
const MAX_CODE_FAILURES = 2;
/** On a fresh page Teams ignores clicks until its draft state has synced. */
const RETRY_CLICK_MS = 1_500;
const MAX_CLICKS = 6;
const GIVE_UP_MS = 10_000;

export function createWireSender({ page, bridge, allow, useCodeBlock, wait, now = Date.now }: WireSenderDeps): WireSender {
  /** Ends when every send so far has ended; never rejects. */
  let queue: Promise<unknown> = Promise.resolve();
  /** How often in a row a box of Teams did not take our code block. Teams makes a new box for each chat. */
  const codeFailures = new WeakMap<HTMLElement, number>();

  function isOpen(conversationId: string): boolean {
    const status = page.conversation();
    return status.kind === 'ready' && status.id === conversationId;
  }

  function isOtherChatOpen(conversationId: string): boolean {
    const status = page.conversation();
    return status.kind === 'ready' && status.id !== conversationId;
  }

  const holds = (composer: ComposerHandle, wire: string): boolean =>
    normalizeWireText(page.composerText(composer)) === normalizeWireText(wire);

  async function sendNow(conversationId: string, wire: string): Promise<void> {
    // An empty wire would look like an empty box, and anything without the marker is not encrypted.
    if (!startsWithMarker(wire)) throw new AppError('INTERNAL');
    const composer = page.composer();
    if (!composer) throw new AppError('COMPOSER_NOT_FOUND');
    if (!isOpen(conversationId)) throw new AppError('WRONG_CHAT');
    if (page.hasAttachments(composer)) throw new AppError('ATTACHMENT');

    const draft = page.composerText(composer);
    try {
      await write(conversationId, composer, wire);
      await wait(SETTLE_MS);
      await clickUntilSent(conversationId, wire);
    } catch (error) {
      attempt(() => cleanUp(conversationId, composer, draft));
      throw error instanceof AppError ? error : new AppError('SEND_FAILED');
    }
    // The message is out: a problem from here on must not look like a failed send.
    attempt(() => {
      const current = page.composer();
      if (current && isOpen(conversationId)) putBack(current, draft);
    });
  }

  /** An editor may take in what is pasted after the event has returned. */
  async function holdsSoon(id: string, composer: ComposerHandle, wire: string, checks: number): Promise<boolean> {
    for (let check = 0; !holds(composer, wire); check++) {
      if (check >= checks) return false;
      await wait(POLL_MS);
      if (!isOpen(id)) throw new AppError('WRONG_CHAT');
    }
    return true;
  }

  async function write(conversationId: string, composer: ComposerHandle, wire: string): Promise<void> {
    const { editor } = composer;
    bridge.stash(editor);
    const failures = codeFailures.get(editor) ?? 0;
    if (useCodeBlock() && failures < MAX_CODE_FAILURES) {
      const arrived = await writeAsCode(conversationId, composer, wire);
      if (arrived === 'code') {
        codeFailures.delete(editor);
        return;
      }
      codeFailures.set(editor, arrived === 'text' ? MAX_CODE_FAILURES : failures + 1);
    }
    // As plain text the message is as well encrypted; only the button to copy it is missing.
    if (holds(composer, wire)) return;
    bridge.write(editor, wire);
    if (holds(composer, wire)) return;
    pasteOver(editor, { text: wire });
    if (!(await holdsSoon(conversationId, composer, wire, PASTE_CHECKS))) throw new AppError('COMPOSER_WRITE_FAILED');
  }

  /**
   * The editor's API has no known way to make one of Teams' code blocks, but Teams makes one of
   * code that is pasted. Says how the wire has arrived in the box: with its second line in a code
   * block, as plain text because this editor knows no code blocks, or not at all.
   */
  async function writeAsCode(id: string, composer: ComposerHandle, wire: string): Promise<'code' | 'text' | null> {
    const lines = wireLines(wire);
    const clip = { text: wire, html: codeBlockHtml(lines) };
    for (const paste of [pasteAtCaret, pasteOver]) {
      // At the caret it would be added to what is there.
      if (paste === pasteAtCaret && page.composerText(composer) !== '') continue;
      paste(composer.editor, clip);
      if (await holdsSoon(id, composer, wire, CODE_CHECKS)) return page.holdsCode(composer, lines.code) ? 'code' : 'text';
    }
    return null;
  }

  async function clickUntilSent(conversationId: string, wire: string): Promise<void> {
    const start = now();
    let waited = 0;
    let clicks = 0;
    const pause = async (): Promise<void> => {
      await wait(POLL_MS);
      waited += POLL_MS;
    };
    const isTimeUp = (): boolean => Math.max(waited, now() - start) >= GIVE_UP_MS;

    for (;;) {
      if (!isOpen(conversationId)) throw new AppError(clicks > 0 ? 'MAYBE_SENT' : 'WRONG_CHAT');
      // Teams may have replaced the box since the last look.
      const composer = page.composer();
      if (composer) {
        const code = problemWith(composer, wire, clicks > 0);
        if (code === 'sent') return;
        if (code) throw new AppError(code);
      }
      if (clicks >= MAX_CLICKS || isTimeUp()) throw new AppError('SEND_FAILED');

      const button = composer?.footer.querySelector<HTMLButtonElement>(SEL.sendButton);
      if (!button || button.disabled || button.getAttribute('aria-disabled') === 'true') {
        await pause();
        continue;
      }
      // Nothing may be awaited between the checks above and this click.
      clicks++;
      allow(() => button.click());

      for (let passed = 0; passed < RETRY_CLICK_MS; passed += POLL_MS) {
        // Looked at before the first pause: once another chat is open nobody can tell any more.
        const current = page.composer();
        if (current && isOpen(conversationId) && page.composerText(current) === '') return;
        await pause();
        if (isOtherChatOpen(conversationId)) throw new AppError('MAYBE_SENT');
      }
    }
  }

  /** Why the box must not be sent as it is; null when it holds exactly the wire. */
  function problemWith(composer: ComposerHandle, wire: string, clicked: boolean): ErrorCode | 'sent' | null {
    const text = normalizeWireText(page.composerText(composer));
    // Teams empties the box when it has accepted the message.
    if (clicked && text === '') return 'sent';
    if (text === normalizeWireText(wire)) return page.hasAttachments(composer) ? 'ATTACHMENT' : null;
    if (!clicked) return 'COMPOSER_WRITE_FAILED';
    // Our text is gone and something else is there, such as a quote for the next message: Teams has
    // most likely taken the message, so it must not be reported as not sent.
    return containsMarker(text) ? 'SEND_FAILED' : 'MAYBE_SENT';
  }

  /** Takes the wire out of every box it may be in and gives the chat its draft back. */
  function cleanUp(conversationId: string, original: ComposerHandle, draft: string): void {
    const current = page.composer();
    if (current) {
      removeOurs(current);
      // In another chat the draft would end up with the wrong person.
      if (isOpen(conversationId)) putBack(current, draft);
    }
    // The old chat's box may still be there, hidden; only while it holds our text is it surely still that chat's.
    if (current?.editor !== original.editor && original.editor.isConnected && removeOurs(original)) {
      putBack(original, draft);
    }
  }

  /** Text without our marker is the user's or another chat's, and stays. True when ours was there and is gone. */
  function removeOurs(composer: ComposerHandle): boolean {
    return containsMarker(page.composerText(composer)) && page.clearComposer(composer);
  }

  function putBack(composer: ComposerHandle, draft: string): void {
    const isEmpty = (): boolean => page.composerText(composer) === '';
    if (!isEmpty()) return;
    bridge.restore(composer.editor);
    // The editor API was missing, or Teams has made a new editor that remembers nothing.
    if (isEmpty() && draft !== '' && !startsWithMarker(draft)) pasteOver(composer.editor, { text: draft });
  }

  return {
    send(conversationId, wire) {
      const result = queue.then(() => sendNow(conversationId, wire));
      queue = result.catch(() => undefined);
      return result;
    },
  };
}

function attempt(action: () => void): void {
  try {
    action();
  } catch {
    // Best effort: the outcome of the send is already decided.
  }
}
