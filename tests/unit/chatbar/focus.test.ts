// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppError } from '../../../src/shared/errors';
import { A, B, WIRE, deferred, flush, ready, setup } from './harness';

afterEach(() => void vi.useRealTimers());

function open() {
  const t = setup();
  t.save(A, true);
  t.save(B, true);
  const composer = t.makeComposer();
  t.bar.sync(composer, ready(A));
  /** Something else on the page that can have the focus. */
  const other = <K extends 'input' | 'button'>(tag: K): HTMLElementTagNameMap[K] => {
    const element = document.createElement(tag);
    document.body.append(element);
    element.focus();
    return element;
  };
  return { ...t, composer, other, isFocused: () => document.activeElement === t.host && t.root.activeElement === t.input() };
}

describe('the focus when a protected chat opens', () => {
  it('comes from the clicked entry of the chat list', () => {
    const t = open();
    t.other('button');
    t.bar.sync(t.composer, ready(B));
    expect(t.isFocused()).toBe(true);
  });

  it('comes from there too when the chat before was not protected', () => {
    const t = open();
    t.save(B, false);
    t.bar.sync(t.composer, ready(B));
    t.other('button');
    t.bar.sync(t.composer, ready(A));
    expect(t.isFocused()).toBe(true);
  });

  it('is taken once: afterwards the user may go where they like', () => {
    const t = open();
    const button = t.other('button');
    t.bar.sync(t.composer, ready(A));
    expect(document.activeElement).toBe(button);
  });

  it('is never taken from a field the user is typing in', () => {
    const t = open();
    const search = t.other('input');
    t.bar.sync(t.composer, ready(B));
    expect(document.activeElement).toBe(search);
    const editing = document.createElement('div');
    editing.setAttribute('contenteditable', 'true');
    editing.tabIndex = 0;
    document.body.append(editing);
    editing.focus();
    t.bar.sync(t.composer, ready(A));
    expect(document.activeElement).toBe(editing);
  });

  it('is not taken from the key box when encryption is turned on elsewhere', () => {
    const t = open();
    t.save(A, false);
    t.changed();
    t.$('open-keys').click();
    expect(t.root.activeElement).toBe(t.$('key-input'));
    t.save(A, true);
    t.changed();
    expect(t.barState()).toBe('on');
    expect(t.root.activeElement).toBe(t.$('key-input'));
  });
});

describe('the focus around a send', () => {
  it('goes to the input at once after a click on the button', () => {
    const t = open();
    t.type('secure-input', 'một');
    t.$('secure-send').focus();
    t.$('secure-send').click();
    expect(t.isFocused()).toBe(true);
  });

  it.each([null, new AppError('SEND_FAILED')])('stays in the field the user went on to (error: %s)', async (error) => {
    const t = open();
    const wait = deferred<void>();
    t.send.mockReturnValue(wait.promise);
    t.type('secure-input', 'một');
    t.press('Enter');
    const search = t.other('input');
    if (error) wait.reject(error);
    else wait.resolve();
    await flush();
    expect(document.activeElement).toBe(search);
  });

  it.each([true, false])('is on a button afterwards only if the message went out (it did: %s)', async (sent) => {
    const t = open();
    const wait = deferred<void>();
    t.send.mockReturnValue(wait.promise);
    t.type('secure-input', 'một');
    t.press('Enter');
    const button = t.other('button');
    if (sent) wait.resolve();
    else wait.reject(new AppError('COMPOSER_WRITE_FAILED'));
    await flush();
    expect(document.activeElement).toBe(sent ? button : t.host);
  });

  it('comes back when the page lost it', async () => {
    const t = open();
    t.type('secure-input', 'một');
    t.press('Enter');
    t.input().blur();
    await flush();
    expect(t.isFocused()).toBe(true);
  });
});

describe('text that turns up in Teams\' box while encryption is on', () => {
  it('is taken over with the focus, as after "Reply"', () => {
    const t = open();
    t.type('secure-input', 'đang viết');
    t.other('button');
    t.composer.editor.textContent = `${WIRE} trả lời`;
    t.bar.sync(t.composer, ready(A));
    expect(t.input().value).toBe('đang viết\n trả lời');
    expect(t.composer.editor.textContent).toBe('');
    expect(t.isFocused()).toBe(true);
  });

  it('leaves the focus in the search box', () => {
    const t = open();
    const search = t.other('input');
    t.composer.editor.textContent = 'nháp';
    t.bar.sync(t.composer, ready(A));
    expect(t.input().value).toBe('nháp');
    expect(document.activeElement).toBe(search);
  });

  it('is taken over however often the user replies in one chat', () => {
    vi.useFakeTimers();
    const t = open();
    for (let i = 0; i < 12; i++) {
      t.other('button');
      t.composer.editor.textContent = WIRE;
      t.bar.sync(t.composer, ready(A));
      expect(t.composer.editor.textContent).toBe('');
      expect(t.isFocused()).toBe(true);
      vi.advanceTimersByTime(3000);
    }
  });

  it.each([null, B])('stays there while the box names %s', (id) => {
    const t = open();
    t.other('button');
    t.composer.editor.textContent = 'cho người khác';
    t.page.boxChatId.mockReturnValue(id);
    t.bar.sync(t.composer, ready(A));
    t.bar.sync(t.composer, ready(B === id ? A : B));
    expect(t.page.clearComposer).not.toHaveBeenCalled();
    expect(t.composer.editor.textContent).toBe('cho người khác');
    expect(t.input().value).toBe('');
  });

  it('is taken over without a name on the box when the user has just turned encryption on', async () => {
    const t = open();
    t.page.boxChatId.mockReturnValue(null);
    t.save(A, false);
    t.changed();
    t.composer.editor.textContent = 'viết trước khi bật';
    t.$('toggle').click();
    await flush();
    expect(t.input().value).toBe('viết trước khi bật');
    expect(t.composer.editor.textContent).toBe('');
    // That was for this one time: a later text without a name is not known to be for this chat.
    t.composer.editor.textContent = 'của ai?';
    t.bar.sync(t.composer, ready(A));
    expect(t.composer.editor.textContent).toBe('của ai?');
  });
});

describe('text selected in a message', () => {
  it('stays selected when a message has been sent meanwhile', async () => {
    const t = open();
    const wait = deferred<void>();
    t.send.mockReturnValue(wait.promise);
    t.type('secure-input', 'một');
    t.press('Enter');
    await flush();
    const message = document.createElement('p');
    message.textContent = 'số tài khoản 123';
    document.body.append(message);
    t.input().blur();
    document.getSelection()!.selectAllChildren(message);
    wait.resolve();
    await flush();
    expect(document.getSelection()!.toString()).toBe('số tài khoản 123');
    expect(document.activeElement).toBe(document.body);
  });
});
