// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createInputShield } from '../../../src/content/guard/input-shield';
import type { InputShield } from '../../../src/content/contracts';
import { ALL_RAN, listenLikeThePage } from './page';

const TYPES = [
  'keydown', 'keypress', 'keyup', 'beforeinput', 'input', 'paste', 'copy', 'cut',
  'compositionstart', 'compositionupdate', 'compositionend', 'textInput', 'dragstart', 'dragover', 'drop',
];
const DROP_TYPES = ['dragover', 'drop'];

let shield: InputShield;
let host: HTMLElement;
let inner: HTMLTextAreaElement;
let page: ReturnType<typeof listenLikeThePage>;

function fire(target: Element, type: string): Event {
  const event = new Event(type, { bubbles: true, cancelable: true, composed: true });
  target.dispatchEvent(event);
  return event;
}

beforeEach(() => {
  shield = createInputShield(window);
  host = document.createElement('tce-bar');
  inner = document.createElement('textarea');
  host.attachShadow({ mode: 'closed' }).appendChild(inner);
  document.body.appendChild(host);
  page = listenLikeThePage(TYPES, host);
});

afterEach(() => {
  shield.destroy();
  page.stop();
  document.body.replaceChildren();
});

describe('input shield', () => {
  it.each(TYPES)('hides %s inside a protected host from the page', (type) => {
    shield.protect(host);
    fire(inner, type);
    expect(page.seen).toEqual([]);
  });

  it.each(TYPES)('leaves %s in an unprotected element alone', (type) => {
    shield.protect(document.createElement('tce-bar'));
    const event = fire(inner, type);
    expect(page.seen).toEqual(ALL_RAN);
    expect(event.defaultPrevented).toBe(false);
  });

  it.each(TYPES.filter((type) => !DROP_TYPES.includes(type)))('keeps the browser action of %s', (type) => {
    shield.protect(host);
    expect(fire(inner, type).defaultPrevented).toBe(false);
  });

  it.each(DROP_TYPES)('cancels %s so that the browser does not open a file', (type) => {
    shield.protect(host);
    expect(fire(inner, type).defaultPrevented).toBe(true);
  });

  it.each(['keydown', 'input', 'paste'] as const)('gives %s to its handler only, which may cancel it', (type) => {
    const handlers = { keydown: vi.fn(), input: vi.fn(), paste: vi.fn() };
    handlers[type].mockImplementation((event: Event) => event.preventDefault());
    shield.protect(host, handlers);
    const event = fire(inner, type);
    expect(handlers[type]).toHaveBeenCalledExactlyOnceWith(event);
    expect(handlers.keydown.mock.calls.length + handlers.input.mock.calls.length + handlers.paste.mock.calls.length).toBe(1);
    expect(event.defaultPrevented).toBe(true);
  });

  it('hides the event and reports nothing when a handler throws', () => {
    const onError = vi.fn((event: Event) => event.preventDefault());
    window.addEventListener('error', onError);
    shield.protect(host, { keydown: () => { throw new Error('boom'); } });
    fire(inner, 'keydown');
    window.removeEventListener('error', onError);
    expect(page.seen).toEqual([]);
    expect(onError).not.toHaveBeenCalled();
  });

  it('ends one protection without ending another one of the same host', () => {
    const first = vi.fn();
    const second = vi.fn();
    const endFirst = shield.protect(host, { keydown: first });
    const endSecond = shield.protect(host, { keydown: second });
    endFirst();
    endFirst();
    fire(inner, 'keydown');
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledOnce();
    expect(page.seen).toEqual([]);
    endSecond();
    fire(inner, 'keydown');
    expect(second).toHaveBeenCalledOnce();
    expect(page.seen).toEqual(ALL_RAN);
  });

  it('does nothing after destroy', () => {
    const keydown = vi.fn();
    shield.protect(host, { keydown });
    shield.destroy();
    fire(inner, 'keydown');
    expect(keydown).not.toHaveBeenCalled();
    expect(page.seen).toEqual(ALL_RAN);
  });
});
