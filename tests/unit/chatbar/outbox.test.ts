// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppError, describeError } from '../../../src/shared/errors';
import { A, B, WIRE, deferred, flush, ready, setup } from './harness';

/** They listen on the window, which all tests of this file share. */
const bars: { destroy(): void }[] = [];

afterEach(() => {
  vi.useRealTimers();
  for (const bar of bars.splice(0)) bar.destroy();
});

const SENDING = 'Đang gửi… Đừng đóng trang này.';

/** Every message becomes a wire that names its text, and every send waits for the test. */
function open() {
  const t = setup();
  bars.push(t.bar);
  t.save(A, true);
  t.save(B, true);
  const composer = t.makeComposer();
  t.bar.sync(composer, ready(A));
  t.answers['message.encrypt'] = ({ text }: { text: string }) => ({ wire: `${WIRE} ${text}` });
  const sends: ReturnType<typeof deferred<void>>[] = [];
  t.send.mockImplementation(() => {
    const next = deferred<void>();
    sends.push(next);
    return next.promise;
  });
  const write = (text: string): void => {
    t.type('secure-input', text);
    t.press('Enter');
  };
  /** Ends the send that is running now. */
  const end = async (error?: AppError): Promise<void> => {
    await flush();
    const current = sends.at(-1)!;
    if (error) current.reject(error);
    else current.resolve();
    await flush();
  };
  const sent = () => t.send.mock.calls.map(([id, wire]) => [id, wire.slice(WIRE.length + 1)]);
  return { ...t, composer, write, end, sent, help: () => t.root.querySelector('.help')!.textContent };
}

describe('the outbox', () => {
  it('empties the input at once and sends one message after the other, in order', async () => {
    const t = open();
    t.write('một');
    expect(t.input().value).toBe('');
    t.write('hai');
    t.write('ba');
    t.type('secure-input', 'đang viết');
    await flush();
    expect(t.sent()).toEqual([[A, 'một']]);
    await t.end();
    expect(t.sent()).toEqual([[A, 'một'], [A, 'hai']]);
    await t.end();
    await t.end();
    expect(t.sent()).toEqual([[A, 'một'], [A, 'hai'], [A, 'ba']]);
    expect(t.input().value).toBe('đang viết');
  });

  it('gives a failed message and those behind it back above what was typed since', async () => {
    const t = open();
    t.write('một');
    t.write('hai');
    t.write('ba');
    t.type('secure-input', 'bốn');
    await t.end();
    await t.end(new AppError('SEND_FAILED'));
    expect(t.input().value).toBe('hai\nba\nbốn');
    expect(t.$('secure-error').textContent).toBe(describeError('SEND_FAILED'));
    expect(t.toast).not.toHaveBeenCalled();
    expect(t.sent()).toEqual([[A, 'một'], [A, 'hai']]);
    // The next key press must not wipe the reason away.
    t.type('secure-input', 'hai\nba\nbốn!');
    expect(t.$('secure-error').textContent).toBe(describeError('SEND_FAILED'));
    t.press('Enter');
    expect(t.$('secure-error').textContent).toBe('');
    await t.end();
    expect(t.sent().at(-1)).toEqual([A, 'hai\nba\nbốn!']);
  });

  it('forgets the error when the user deletes the text', async () => {
    const t = open();
    t.write('một');
    await t.end(new AppError('SEND_FAILED'));
    t.type('secure-input', '');
    expect(t.$('secure-error').textContent).toBe('');
  });

  it('leaves the caret where the user is typing when text comes back above', async () => {
    const t = open();
    t.write('một');
    t.type('secure-input', 'hai bốn');
    t.input().setSelectionRange(3, 3);
    await t.end(new AppError('SEND_FAILED'));
    expect(t.input().value).toBe('một\nhai bốn');
    expect([t.input().selectionStart, t.input().selectionEnd]).toEqual([7, 7]);
  });

  it('goes on with the messages for other chats, and says in a toast what failed', async () => {
    const t = open();
    t.write('An 1');
    t.write('An 2');
    t.bar.sync(t.composer, ready(B));
    t.write('Bình 1');
    t.write('Bình 2');
    await t.end(new AppError('MAYBE_SENT'));
    expect(t.toast.mock.calls).toEqual([[describeError('MAYBE_SENT'), 'error']]);
    expect(t.input().value).toBe('');
    expect(t.$('secure-error').textContent).toBe('');
    await t.end();
    await t.end();
    expect(t.sent()).toEqual([[A, 'An 1'], [B, 'Bình 1'], [B, 'Bình 2']]);
    t.bar.sync(t.composer, ready(A));
    expect(t.input().value).toBe('An 1\nAn 2');
    expect(t.$('secure-error').textContent).toBe(describeError('MAYBE_SENT'));
  });

  it('asks the page which chat is open: the last sync may be out of date', async () => {
    const t = open();
    t.write('một');
    await flush();
    t.page.conversation.mockReturnValue(ready(B));
    await t.end(new AppError('WRONG_CHAT'));
    expect(t.toast).toHaveBeenCalledWith(describeError('WRONG_CHAT'), 'error');
  });

  it('says that it is sending after one second, only in that chat, until all is sent', async () => {
    vi.useFakeTimers();
    const t = open();
    const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms);
    const waiting = [deferred<void>(), deferred<void>()];
    t.send.mockReturnValueOnce(waiting[0]!.promise).mockReturnValueOnce(waiting[1]!.promise);
    t.write('một');
    t.write('hai');
    await tick(950);
    expect(t.help()).toContain('Enter để gửi');
    await tick(100);
    expect(t.help()).toBe(SENDING);
    t.bar.sync(t.composer, ready(B));
    expect(t.help()).toContain('Enter để gửi');
    t.bar.sync(t.composer, ready(A));
    waiting[0]!.resolve();
    await tick(0);
    expect(t.help()).toBe(SENDING);
    waiting[1]!.resolve();
    await tick(0);
    expect(t.help()).toContain('Enter để gửi');
    // A quick one afterwards starts from zero again.
    t.write('ba');
    await tick(500);
    expect(t.help()).toContain('Enter để gửi');
  });

  it('sends nothing more after destroy', async () => {
    const t = open();
    t.write('một');
    t.write('hai');
    await flush();
    t.bar.destroy();
    await t.end();
    expect(t.sent()).toEqual([[A, 'một']]);
  });
});

describe('leaving the page', () => {
  const leave = (): boolean => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));

  it('makes the browser ask only while a message has not been taken by Teams', async () => {
    const t = open();
    t.type('secure-input', 'chưa gửi');
    expect(leave()).toBe(false);
    t.write('một');
    t.write('hai');
    expect(leave()).toBe(true);
    await t.end();
    expect(leave()).toBe(true);
    await t.end();
    expect(leave()).toBe(false);
  });

  it('never asks after destroy', async () => {
    const t = open();
    t.write('một');
    t.bar.destroy();
    expect(leave()).toBe(false);
  });
});
