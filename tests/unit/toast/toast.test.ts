// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ShowToast } from '../../../src/content/contracts';
import { createToast } from '../../../src/content/toast';
import { byRef, shadowRootOf } from '../../../src/content/ui/dom';

let show: ShowToast;

const hosts = (): Element[] => [...document.querySelectorAll('tce-toast')];
function text(): HTMLElement {
  const [host] = hosts();
  return byRef(shadowRootOf(host!)!, 'toast-text');
}

beforeEach(() => {
  vi.useFakeTimers();
  if (!document.body) document.documentElement.append(document.createElement('body'));
  document.body.replaceChildren();
  show = createToast(document);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('toast', () => {
  it('adds nothing to the page before the first message', () => {
    expect(hosts()).toEqual([]);
  });

  it.each([
    ['info', 'status', 4_000],
    ['error', 'alert', 8_000],
  ] as const)('shows %s with role %s for %d ms', (kind, role, ms) => {
    show('Xin chào', kind);
    expect(text().textContent).toBe('Xin chào');
    expect(text().getAttribute('role')).toBe(role);
    expect(hosts()[0]?.shadowRoot).toBeNull();
    vi.advanceTimersByTime(ms - 1);
    expect(hosts()).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(hosts()).toEqual([]);
  });

  it('is an info message by default', () => {
    show('a');
    expect(text().getAttribute('role')).toBe('status');
  });

  it('replaces the old message and starts the time again', () => {
    show('a', 'error');
    vi.advanceTimersByTime(7_000);
    show('b');
    expect(hosts()).toHaveLength(1);
    expect(text().textContent).toBe('b');
    expect(text().getAttribute('role')).toBe('status');
    vi.advanceTimersByTime(3_999);
    expect(hosts()).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(hosts()).toEqual([]);
  });

  it('closes with its button and can show the next message in full', () => {
    show('a');
    vi.advanceTimersByTime(3_000);
    byRef(shadowRootOf(hosts()[0]!)!, 'toast-close').click();
    expect(hosts()).toEqual([]);
    show('b');
    vi.advanceTimersByTime(3_999);
    expect(text().textContent).toBe('b');
  });

  it('shows markup as text', () => {
    show('<img src=x>');
    expect(text().textContent).toBe('<img src=x>');
    expect(text().children).toHaveLength(0);
  });

  it('comes back when the page has thrown its element away', () => {
    show('a');
    document.body.replaceChildren();
    show('b');
    expect(text().textContent).toBe('b');
  });

  it('waits for the body, then shows the latest message for its full time', async () => {
    document.body.remove();
    show('a');
    show('b', 'error');
    vi.advanceTimersByTime(20_000);
    expect(hosts()).toEqual([]);
    document.documentElement.append(document.createElement('body'));
    await vi.waitFor(() => expect(hosts()).toHaveLength(1));
    expect(text().textContent).toBe('b');
    expect(text().getAttribute('role')).toBe('alert');
    vi.advanceTimersByTime(7_000);
    expect(hosts()).toHaveLength(1);
    vi.advanceTimersByTime(1_000);
    expect(hosts()).toEqual([]);
  });

  it('does not let a message that waited replace a newer one', async () => {
    document.body.remove();
    show('old');
    document.documentElement.append(document.createElement('body'));
    show('new');
    await vi.waitFor(() => expect(hosts()).toHaveLength(1));
    await Promise.resolve();
    expect(text().textContent).toBe('new');
  });
});
