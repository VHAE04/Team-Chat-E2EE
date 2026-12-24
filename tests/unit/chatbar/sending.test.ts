// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { AppError, describeError } from '../../../src/shared/errors';
import { A, B, KEY_WIRE, WIRE, deferred, flush, ready, setup } from './harness';

function open(options?: { trusted?: boolean }) {
  const t = setup(options);
  t.save(A, true);
  t.save(B, true);
  const composer = t.makeComposer();
  t.bar.sync(composer, ready(A));
  return { ...t, composer };
}

describe('sending', () => {
  it('encrypts for the open chat, sends the result and empties the input', async () => {
    const t = open();
    t.type('secure-input', 'chào\nbạn');
    expect(t.press('Enter').defaultPrevented).toBe(true);
    await flush();
    expect(t.calls('message.encrypt')).toEqual([{ conversationId: A, text: 'chào\nbạn' }]);
    expect(t.send.mock.calls).toEqual([[A, WIRE]]);
    expect(t.input().value).toBe('');
    expect(t.root.activeElement).toBe(t.input());
    expect(t.input().readOnly).toBe(false);
  });

  it('leaves Enter to the input method and to new lines', async () => {
    const t = open();
    t.type('secure-input', 'tieengs');
    for (const init of [{ isComposing: true }, { keyCode: 229 }, { shiftKey: true }]) {
      expect(t.press('Enter', init).defaultPrevented).toBe(false);
    }
    await flush();
    expect(t.call).not.toHaveBeenCalled();
    expect(t.input().value).toBe('tieengs');
  });

  it('ignores empty text, and Enter outside the input', async () => {
    const t = open();
    t.type('secure-input', ' \n ');
    t.press('Enter');
    t.type('secure-input', 'x');
    t.$('open-keys').focus();
    expect(t.press('Enter').defaultPrevented).toBe(false);
    await flush();
    expect(t.call).not.toHaveBeenCalled();
  });

  it('sends once for a double Enter, stays open for typing and locks the switch meanwhile', async () => {
    const t = open();
    const wait = deferred<void>();
    t.send.mockReturnValue(wait.promise);
    t.type('secure-input', 'một lần');
    t.press('Enter');
    t.press('Enter');
    await flush();
    expect(t.input().readOnly).toBe(false);
    expect(t.input().value).toBe('');
    t.press('Enter');
    t.$('secure-send').click();
    t.$('toggle').click();
    wait.resolve();
    await flush();
    expect(t.send).toHaveBeenCalledOnce();
    expect(t.calls('conversation.setEnabled')).toEqual([]);
  });

  it.each(['encrypt', 'send'])('keeps the text and says why when %s fails', async (step) => {
    const t = open();
    if (step === 'encrypt') t.answers['message.encrypt'] = () => Promise.reject(new AppError('TOO_LONG'));
    else t.send.mockRejectedValue(new AppError('ATTACHMENT'));
    t.type('secure-input', 'giữ lại');
    t.press('Enter');
    await flush();
    expect(t.input().value).toBe('giữ lại');
    expect(t.input().readOnly).toBe(false);
    expect(t.$('secure-error').textContent).toBe(describeError(step === 'encrypt' ? 'TOO_LONG' : 'ATTACHMENT'));
    if (step === 'encrypt') expect(t.send).not.toHaveBeenCalled();
    // The user may have been typing on when it failed, so the reason stays until the next try.
    t.type('secure-input', 'sửa');
    expect(t.$('secure-error').textContent).not.toBe('');
    t.answers['message.encrypt'] = () => ({ wire: WIRE });
    t.send.mockResolvedValue(undefined);
    t.press('Enter');
    expect(t.$('secure-error').textContent).toBe('');
    await flush();
    expect(t.$('secure-error').textContent).toBe('');
  });

  it('never hands text without the marker to the sender', async () => {
    const t = open();
    t.answers['message.encrypt'] = ({ text }: { text: string }) => ({ wire: text });
    t.type('secure-input', 'trần');
    t.press('Enter');
    await flush();
    expect(t.send).not.toHaveBeenCalled();
    expect(t.input().value).toBe('trần');
  });

  it('ignores made-up events by default', async () => {
    const t = open({ trusted: false });
    t.type('secure-input', 'x');
    t.press('Enter');
    t.$('secure-send').click();
    t.$('toggle').click();
    t.$('share-key').click();
    await flush();
    expect(t.call).not.toHaveBeenCalled();
    expect(t.barState()).toBe('on');
  });

  it('does not send after destroy', async () => {
    const t = open();
    const wait = deferred<{ wire: string }>();
    t.answers['message.encrypt'] = () => wait.promise;
    t.type('secure-input', 'x');
    t.press('Enter');
    t.bar.destroy();
    wait.resolve({ wire: WIRE });
    await flush();
    expect(t.send).not.toHaveBeenCalled();
  });
});

describe('drafts', () => {
  it('belong to one chat each', () => {
    const t = open();
    t.type('secure-input', 'cho An');
    t.bar.sync(t.composer, ready(B));
    expect(t.input().value).toBe('');
    t.type('secure-input', 'cho Bình');
    t.bar.sync(t.composer, ready(A));
    expect(t.input().value).toBe('cho An');
    t.bar.sync(t.composer, ready(B));
    expect(t.input().value).toBe('cho Bình');
  });

  it('a send that ends in another chat empties only its own draft', async () => {
    const t = open();
    const wait = deferred<void>();
    t.send.mockReturnValue(wait.promise);
    t.type('secure-input', 'cho An');
    t.press('Enter');
    t.bar.sync(t.composer, ready(B));
    t.type('secure-input', 'cho Bình');
    wait.resolve();
    await flush();
    expect(t.send.mock.calls).toEqual([[A, WIRE]]);
    expect(t.input().value).toBe('cho Bình');
    t.bar.sync(t.composer, ready(A));
    expect(t.input().value).toBe('');
  });

  it('a send that fails in another chat keeps its draft and tells the user at once', async () => {
    const t = open();
    const wait = deferred<void>();
    t.send.mockReturnValue(wait.promise);
    t.type('secure-input', 'cho An');
    t.press('Enter');
    t.bar.sync(t.composer, ready(B));
    wait.reject(new AppError('WRONG_CHAT'));
    await flush();
    expect(t.toast).toHaveBeenCalledWith(describeError('WRONG_CHAT'), 'error');
    expect(t.$('secure-error').textContent).toBe('');
    t.bar.sync(t.composer, ready(A));
    expect(t.input().value).toBe('cho An');
    expect(t.$('secure-error').textContent).toBe(describeError('WRONG_CHAT'));
  });
});

describe('text in Teams\' box', () => {
  it('moves to our input when an "on" chat opens, below an earlier draft', () => {
    const t = open();
    t.type('secure-input', 'trước');
    t.bar.sync(t.composer, { kind: 'unknown' });
    t.composer.editor.textContent = 'sau';
    t.bar.sync(t.composer, ready(A));
    expect(t.input().value).toBe('trước\nsau');
    expect(t.composer.editor.textContent).toBe('');
  });

  it('is only cleared when it is one of our messages', () => {
    const t = open();
    t.composer.editor.textContent = WIRE;
    t.bar.sync(t.composer, ready(A));
    expect(t.input().value).toBe('');
    expect(t.composer.editor.textContent).toBe('');
  });

  it('stays while encryption is off', () => {
    const t = open();
    t.save(A, false);
    t.composer.editor.textContent = 'thường';
    t.bar.sync(t.composer, ready(A));
    expect(t.page.clearComposer).not.toHaveBeenCalled();
  });

  it('is not touched while a send is running', async () => {
    const t = open();
    const wait = deferred<void>();
    t.send.mockImplementation(() => {
      t.composer.editor.textContent = WIRE;
      return wait.promise;
    });
    t.type('secure-input', 'x');
    t.press('Enter');
    await flush();
    t.bar.sync(t.composer, ready(A));
    t.bar.sync(t.composer, ready(B));
    expect(t.page.clearComposer).not.toHaveBeenCalled();
    expect(t.composer.editor.textContent).toBe(WIRE);
    wait.resolve();
    await flush();
  });

  it('is copied once and not fought over forever when it cannot be cleared', () => {
    const t = open();
    t.page.clearComposer.mockReturnValue(false);
    t.composer.editor.textContent = 'cứng đầu';
    for (let i = 0; i < 20; i++) t.bar.sync(t.composer, ready(A));
    expect(t.input().value).toBe('cứng đầu');
    expect(t.page.clearComposer.mock.calls.length).toBeLessThan(10);
  });
});

describe('the switch', () => {
  it('turns on, moves the text over and focuses the input; turns off and keeps the draft', async () => {
    const t = setup();
    t.save(A, false);
    const composer = t.makeComposer('đang gõ');
    t.bar.sync(composer, ready(A, 'An'));
    t.$('toggle').focus();
    t.$('toggle').click();
    await flush();
    expect(t.calls('conversation.setEnabled')).toEqual([{ conversation: { id: A, title: 'An' }, enabled: true }]);
    expect(t.barState()).toBe('on');
    expect(t.input().value).toBe('đang gõ');
    expect(t.root.activeElement).toBe(t.input());
    t.$('toggle').click();
    await flush();
    expect(t.barState()).toBe('off');
    expect(composer.editor.textContent).toBe('');
    t.save(A, true);
    t.changed();
    expect(t.input().value).toBe('đang gõ');
  });

  it('stays as it was when the background refuses', async () => {
    const t = open();
    t.answers['conversation.setEnabled'] = () => Promise.reject(new AppError('INTERNAL'));
    t.$('toggle').click();
    await flush();
    expect(t.barState()).toBe('on');
    expect(t.toast).toHaveBeenCalledWith(describeError('INTERNAL'), 'error');
  });
});

describe('focus when an "on" chat opens', () => {
  it('is taken from Teams\' box and from nowhere, not from other elements', () => {
    const t = setup();
    t.save(A, true);
    const composer = t.makeComposer();
    const search = document.createElement('input');
    document.body.append(search);
    search.focus();
    t.bar.sync(composer, ready(A));
    expect(document.activeElement).toBe(search);

    t.bar.sync(null, ready(A));
    composer.editor.focus();
    t.bar.sync(composer, ready(A));
    expect(t.root.activeElement).toBe(t.input());

    t.bar.sync(null, ready(A));
    expect(document.activeElement).toBe(document.body);
    t.bar.sync(composer, ready(A));
    expect(t.root.activeElement).toBe(t.input());
  });
});

describe('sharing the public key', () => {
  it('sends it and says so, or says why not', async () => {
    const t = setup();
    t.bar.sync(t.makeComposer(), ready(A));
    t.$('share-key').click();
    t.$('share-key').click();
    await flush();
    expect(t.send.mock.calls).toEqual([[A, KEY_WIRE]]);
    expect(t.toast).toHaveBeenLastCalledWith('Đã gửi public key của bạn.');
    t.send.mockRejectedValue(new AppError('SEND_FAILED'));
    t.$('share-key').click();
    await flush();
    expect(t.toast).toHaveBeenLastCalledWith(describeError('SEND_FAILED'), 'error');
  });
});
