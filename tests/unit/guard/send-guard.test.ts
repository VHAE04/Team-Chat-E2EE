// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BlockedAction, SendGuard } from '../../../src/content/contracts';
import { createSendGuard } from '../../../src/content/guard/send-guard';
import { ALL_RAN, listenLikeThePage } from './page';

const isProtected = vi.fn<(footer: Element | null) => boolean>();
const onBlocked = vi.fn<(action: BlockedAction) => void>();

let guard: SendGuard;
let page: ReturnType<typeof listenLikeThePage> | undefined;

function el(tag: string, attrs: Record<string, string>, ...children: Element[]): HTMLElement {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) element.setAttribute(name, value);
  element.append(...children);
  return element;
}

const editorAttrs = { role: 'textbox', contenteditable: 'true' };
let paragraph: HTMLElement;
let icon: HTMLElement;
let button: HTMLElement;
let footer: HTMLElement;

beforeEach(() => {
  isProtected.mockReset().mockReturnValue(true);
  onBlocked.mockReset();
  paragraph = el('p', {});
  icon = el('span', {});
  button = el('button', { 'data-tid': 'newMessageCommands-send' }, icon);
  footer = el(
    'div',
    { 'data-tid': 'chat-pane-compose-message-footer' },
    el('div', { 'data-tid': 'ckeditor', ...editorAttrs }, paragraph),
    button,
  );
  document.body.append(footer);
  guard = createSendGuard({ win: window, isProtected, onBlocked });
});

afterEach(() => {
  guard.destroy();
  page?.stop();
  document.body.replaceChildren();
});

function dispatch(target: Element, event: Event): Event {
  page?.stop();
  page = listenLikeThePage([event.type], target);
  target.dispatchEvent(event);
  return event;
}

const press = (target: Element, init: KeyboardEventInit = {}): Event =>
  dispatch(target, new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, composed: true, ...init }));

const mouse = (target: Element, type = 'click'): Event =>
  dispatch(target, new MouseEvent(type, { bubbles: true, cancelable: true, composed: true }));

function expectBlocked(event: Event, action: BlockedAction): void {
  expect(page?.seen).toEqual([]);
  expect(event.defaultPrevented).toBe(true);
  expect(onBlocked).toHaveBeenCalledExactlyOnceWith(action);
}

function expectPassed(event: Event): void {
  expect(page?.seen).toEqual(ALL_RAN);
  expect(event.defaultPrevented).toBe(false);
  expect(onBlocked).not.toHaveBeenCalled();
}

describe('Enter in the box of Teams', () => {
  it.each<[string, KeyboardEventInit]>([
    ['Enter', {}],
    ['the Enter of the number pad', { code: 'NumpadEnter' }],
    ['Ctrl+Enter', { ctrlKey: true }],
    ['Meta+Enter', { metaKey: true }],
  ])('blocks %s', (_name, init) => {
    expectBlocked(press(paragraph, init), 'enter');
    expect(isProtected).toHaveBeenCalledWith(footer);
  });

  it.each<[string, KeyboardEventInit]>([
    ['Shift+Enter', { shiftKey: true }],
    ['Enter of an input method', { isComposing: true }],
    ['Enter reported as key code 229', { keyCode: 229 }],
    ['another key', { key: 'a' }],
  ])('lets %s pass', (_name, init) => {
    expectPassed(press(paragraph, init));
  });

  it('lets Enter pass in a chat without encryption', () => {
    isProtected.mockReturnValue(false);
    expectPassed(press(paragraph));
  });

  it('lets Enter pass outside an editor and in an editor that is neither the box nor a message', () => {
    expectPassed(press(button));
    const search = el('div', editorAttrs);
    document.body.append(search);
    expectPassed(press(search));
  });

  it('blocks when the protection is unknown', () => {
    isProtected.mockImplementation(() => { throw new Error('boom'); });
    expectBlocked(press(paragraph), 'enter');
  });

  it('blocks when the callback throws, and reports nothing to the page', () => {
    const onError = vi.fn((event: Event) => event.preventDefault());
    window.addEventListener('error', onError);
    onBlocked.mockImplementation(() => { throw new Error('boom'); });
    expectBlocked(press(paragraph), 'enter');
    window.removeEventListener('error', onError);
    expect(onError).not.toHaveBeenCalled();
  });
});

describe('Enter while the mention list is in the page', () => {
  const visible = new DOMRect(10, 10, 200, 40);
  function addList(popupBox: DOMRect, ...optionBoxes: DOMRect[]): void {
    const options = optionBoxes.map((box) => {
      const option = el('div', { role: 'option' });
      option.getBoundingClientRect = () => box;
      return option;
    });
    const popup = el('div', { 'data-tid': 'AutocompletePopup-Mentions' }, ...options);
    popup.getBoundingClientRect = () => popupBox;
    document.body.append(popup);
  }

  it('lets Enter pick a name', () => {
    addList(visible, visible);
    expectPassed(press(paragraph));
  });

  it.each<[string, DOMRect[]]>([
    ['has no option', [visible]],
    ['is not rendered', [new DOMRect(), new DOMRect()]],
    ['is parked outside the window', [new DOMRect(-9999, 0, 200, 40), new DOMRect(-9999, 0, 200, 40)]],
    ['shows none of its options', [visible, new DOMRect()]],
    ['is collapsed around its options', [new DOMRect(10, 10, 200, 0), visible]],
  ])('blocks when the list %s', (_name, [popupBox, ...options]) => {
    addList(popupBox ?? new DOMRect(), ...options);
    expectBlocked(press(paragraph), 'enter');
  });
});

describe('Enter while changing a sent message', () => {
  it.each(['chat-pane-item', 'chat-pane-message', 'channel-pane-message'])('blocks in %s', (tid) => {
    const editor = el('div', editorAttrs);
    document.body.append(el('div', { 'data-tid': tid }, editor));
    expectBlocked(press(editor), 'edit');
    expect(isProtected).toHaveBeenCalledExactlyOnceWith(null);
  });

  it('passes without encryption and with Shift', () => {
    const editor = el('div', editorAttrs);
    document.body.append(el('div', { 'data-tid': 'chat-pane-item' }, editor));
    expectPassed(press(editor, { shiftKey: true }));
    isProtected.mockReturnValue(false);
    expectPassed(press(editor));
  });
});

describe('the text of a sent message that is open for editing', () => {
  const CHANGES = ['focusin', 'compositionstart', 'beforeinput', 'cut', 'paste', 'drop'];
  let editor: HTMLElement;
  let done: HTMLElement;

  beforeEach(() => {
    editor = el('div', { ...editorAttrs, tabindex: '0' }, el('p', {}));
    done = el('button', { type: 'button' });
    document.body.append(el('div', { 'data-tid': 'chat-pane-message' }, editor, done));
  });

  const change = (target: Element, type: string): Event =>
    dispatch(target, new Event(type, { bubbles: true, cancelable: true, composed: true }));

  it.each(CHANGES)('cannot be changed with %s in a protected chat', (type) => {
    expectBlocked(change(editor.firstElementChild as Element, type), 'edit');
    expect(isProtected).toHaveBeenCalledWith(null);
  });

  it.each(CHANGES)('can be changed with %s in a chat without encryption', (type) => {
    isProtected.mockReturnValue(false);
    expectPassed(change(editor, type));
  });

  it.each(CHANGES)('cannot be changed with %s when the protection is unknown', (type) => {
    isProtected.mockImplementation(() => { throw new Error('boom'); });
    expectBlocked(change(editor, type), 'edit');
  });

  it('does not get the focus, and loses it when encryption is turned on meanwhile', () => {
    editor.focus();
    expect(document.activeElement).toBe(document.body);
    isProtected.mockReturnValue(false);
    editor.focus();
    expect(document.activeElement).toBe(editor);
    isProtected.mockReturnValue(true);
    change(editor, 'compositionstart');
    expect(document.activeElement).toBe(document.body);
  });

  it('stays as it is on a page that gives the box its focus back every time', () => {
    let rounds = 0;
    editor.addEventListener('blur', () => {
      rounds++;
      editor.focus();
    });
    editor.focus();
    expect(rounds).toBeLessThan(10);
    expect(document.activeElement).toBe(editor);
    for (const type of CHANGES.filter((name) => name !== 'focusin')) {
      onBlocked.mockClear();
      expectBlocked(change(editor, type), 'edit');
    }
  });

  it('can still be closed: Escape and the buttons around it are left alone', () => {
    expectPassed(press(editor, { key: 'Escape' }));
    expectPassed(change(done, 'focusin'));
    expectPassed(mouse(done));
  });

  it.each(CHANGES)("leaves %s alone in Teams' own box and outside messages", (type) => {
    expectPassed(change(paragraph, type));
    const search = el('div', editorAttrs);
    document.body.append(search);
    expectPassed(change(search, type));
  });

  it('is not guarded any more after destroy', () => {
    guard.destroy();
    for (const type of CHANGES) expectPassed(change(editor, type));
  });
});

describe('the send button', () => {
  it.each(['newMessageCommands-send', 'sendMessageCommands-send'])('blocks a click on or in %s', (tid) => {
    button.setAttribute('data-tid', tid);
    expectBlocked(mouse(button), 'click');
    onBlocked.mockReset();
    expectBlocked(mouse(icon), 'click');
    expect(isProtected).toHaveBeenCalledWith(footer);
  });

  it('blocks a button with another name when it says which chat it sends to', () => {
    button.setAttribute('data-tid', 'callingSidePanel-send');
    expectPassed(mouse(button));
    button.setAttribute('data-track-thread-id', '19:a_b@unq.gbl.spaces');
    expectBlocked(mouse(icon), 'click');
  });

  it('blocks a click made by a script or the keyboard', () => {
    page = listenLikeThePage(['click'], button);
    button.click();
    expect(page.seen).toEqual([]);
    expect(onBlocked).toHaveBeenCalledExactlyOnceWith('click');
  });

  it('blocks the menu that schedules a message', () => {
    expectBlocked(mouse(icon, 'contextmenu'), 'schedule');
  });

  it.each(['click', 'contextmenu'])('blocks %s when the protection is unknown', (type) => {
    isProtected.mockImplementation(() => { throw new Error('boom'); });
    mouse(button, type);
    expect(page?.seen).toEqual([]);
  });

  it.each(['click', 'contextmenu'])('lets %s pass without encryption, and elsewhere always', (type) => {
    expectPassed(mouse(paragraph, type));
    const other = el('button', { 'data-tid': 'newMessageCommands-FilePicker' });
    footer.append(other);
    expectPassed(mouse(other, type));
    isProtected.mockReturnValue(false);
    expectPassed(mouse(button, type));
  });
});

describe('allow', () => {
  it('lets only the click made during the call pass', () => {
    guard.allow(() => expectPassed(mouse(button)));
    expectBlocked(mouse(button), 'click');
  });

  it('keeps blocking Enter and the schedule menu', () => {
    guard.allow(() => {
      expectBlocked(press(paragraph), 'enter');
      onBlocked.mockReset();
      expectBlocked(mouse(button, 'contextmenu'), 'schedule');
    });
  });

  it('restores the rule and passes the error on when the action throws', () => {
    expect(() => guard.allow(() => { throw new Error('boom'); })).toThrow('boom');
    expectBlocked(mouse(button), 'click');
  });

  it('stays open for the rest of the outer call after a nested one', () => {
    guard.allow(() => {
      guard.allow(() => undefined);
      expectPassed(mouse(button));
    });
    expectBlocked(mouse(button), 'click');
  });

  it('does not cover a click made later by the action', async () => {
    let later: Promise<Event> | undefined;
    guard.allow(() => { later = Promise.resolve().then(() => mouse(button)); });
    expectBlocked((await later) as Event, 'click');
  });
});

it('does nothing after destroy', () => {
  guard.destroy();
  expectPassed(press(paragraph));
  expectPassed(mouse(button));
  expectPassed(mouse(button, 'contextmenu'));
});
