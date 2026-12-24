// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { A, B, flush, key, ready, setup } from './harness';

afterEach(() => void vi.useRealTimers());

const covered = (footer: HTMLElement) =>
  footer.hasAttribute('data-tce-covered') && footer.hasAttribute('inert') && getComputedStyle(footer).opacity === '0';

describe('states', () => {
  it('shows no control before the settings are loaded', () => {
    const t = setup();
    t.state.loaded = false;
    t.save(A, true);
    const { footer } = t.makeComposer();
    t.bar.sync({ footer, editor: footer }, ready(A));
    expect(t.barState()).toBe('loading');
    for (const ref of ['toggle', 'open-options', 'open-keys', 'share-key', 'secure-input']) expect(t.shown(ref)).toBe(false);
    expect(footer.hasAttribute('data-tce-covered')).toBe(false);
  });

  it('says so when the settings could not be read, until they are', () => {
    const t = setup();
    t.state.loaded = false;
    const composer = t.makeComposer();
    t.bar.sync(composer, ready(A));
    expect(t.$('status').textContent).toBe('Đang tải cài đặt mã hoá…');
    t.state.failed = true;
    t.bar.sync(composer, ready(A));
    expect(t.$('status').textContent).toBe('Không đọc được cài đặt nên CHƯA mã hoá. Hãy tải lại trang Teams (F5).');
    expect(t.shown('status')).toBe(true);
    expect(composer.footer.hasAttribute('data-tce-covered')).toBe(false);
    t.save(A, true);
    t.state.loaded = true;
    t.changed();
    expect(t.barState()).toBe('on');
  });

  it('asks for a key pair and opens the options page', () => {
    const t = setup();
    t.state.identity = null;
    t.bar.sync(t.makeComposer(), ready(A));
    expect(t.barState()).toBe('no-identity');
    expect(t.$('status').textContent).toBe('Bạn chưa có khoá để mã hoá.');
    expect(t.shown('toggle')).toBe(false);
    t.$('open-options').click();
    expect(t.calls('options.open')).toHaveLength(1);
  });

  it('asks for the other key, except in the chat with yourself', () => {
    const t = setup();
    const composer = t.makeComposer();
    t.bar.sync(composer, ready(A, 'Bình'));
    expect(t.barState()).toBe('no-recipient');
    expect(t.$('status').textContent).toBe('Chưa có public key của Bình.');
    expect(t.$('open-keys').textContent).toBe('Nhập khoá');
    expect(t.shown('share-key')).toBe(true);
    expect(t.shown('toggle')).toBe(false);
    t.bar.sync(composer, ready('48:notes', 'Tôi', 'self'));
    expect(t.barState()).toBe('off');
    expect(t.shown('toggle')).toBe(true);
  });

  it('shows off and on, with the number of keys in a group', () => {
    const t = setup();
    const composer = t.makeComposer();
    t.save(A, false);
    t.bar.sync(composer, ready(A));
    expect(t.barState()).toBe('off');
    expect(t.$('status').textContent).toBe('Không mã hoá');
    expect(t.$('toggle').getAttribute('aria-checked')).toBe('false');
    expect(t.shown('secure-input')).toBe(false);

    t.save(B, true, [key('1'), key('2')]);
    t.bar.sync(composer, ready(B, 'Nhóm', 'group'));
    expect(t.barState()).toBe('on');
    expect(t.$('status').textContent).toBe('🔒 Đang mã hoá với Nhóm · 2 khoá');
    expect(t.$('bar').textContent).toContain('sẽ không đọc được các tin này');
    expect(t.$('toggle').getAttribute('aria-checked')).toBe('true');
    expect(t.input().placeholder).toBe('Nhắn tin mã hoá cho Nhóm…');
  });

  it('explains a new chat, and an unknown one only after 3 seconds', () => {
    vi.useFakeTimers();
    const t = setup();
    const composer = t.makeComposer();
    t.bar.sync(composer, { kind: 'preview' });
    expect(t.barState()).toBe('preview');
    expect(t.$('status').textContent).toContain('Cuộc chat mới');

    t.bar.sync(composer, { kind: 'unknown' });
    vi.advanceTimersByTime(2900);
    t.bar.sync(composer, { kind: 'unknown' });
    expect(t.shown('status')).toBe(false);
    vi.advanceTimersByTime(200);
    expect(t.barState()).toBe('unknown');
    expect(t.shown('status')).toBe(true);
    expect(t.$('status').textContent).toContain('Không nhận ra cuộc chat này');

    t.bar.sync(composer, { kind: 'preview' });
    t.bar.sync(composer, { kind: 'unknown' });
    expect(t.shown('status')).toBe(false);
  });

  it('shows a hostile name as text', () => {
    const t = setup();
    t.save(A, true);
    const name = '<img src=x onerror=alert(1)>';
    t.bar.sync(t.makeComposer(), ready(A, name));
    expect(t.$('status').textContent).toBe(`🔒 Đang mã hoá với ${name}`);
    expect(t.root.querySelector('img')).toBeNull();
  });
});

describe('covering', () => {
  it('covers while on and restores the box exactly', () => {
    const t = setup();
    const composer = t.makeComposer();
    composer.footer.style.setProperty('height', '40px');
    composer.footer.style.setProperty('opacity', '0.9', 'important');
    const before = composer.footer.outerHTML;
    t.save(A, true);
    t.bar.sync(composer, ready(A));
    expect(covered(composer.footer)).toBe(true);
    const style = getComputedStyle(composer.footer);
    expect([style.height, style.pointerEvents]).toEqual(['0px', 'none']);
    expect(style.display).not.toBe('none');
    t.save(A, false);
    t.changed();
    expect(composer.footer.outerHTML).toBe(before);
  });

  it.each(['off', 'preview', 'unknown', 'loading', 'no composer', 'destroy'])('leaves no trace: %s', (next) => {
    const t = setup();
    const composer = t.makeComposer();
    const before = composer.footer.outerHTML;
    t.save(A, true);
    t.save(B, false);
    t.bar.sync(composer, ready(A));
    expect(covered(composer.footer)).toBe(true);
    if (next === 'off') t.bar.sync(composer, ready(B));
    if (next === 'preview' || next === 'unknown') t.bar.sync(composer, { kind: next });
    if (next === 'loading') {
      t.state.loaded = false;
      t.changed();
    }
    if (next === 'no composer') t.bar.sync(null, ready(A));
    if (next === 'destroy') t.bar.destroy();
    expect(composer.footer.outerHTML).toBe(before);
    if (next === 'no composer' || next === 'destroy') expect(document.querySelector('tce-bar')).toBeNull();
  });

  it('moves to a new box, and repairs a cover the page removed', () => {
    const t = setup();
    const first = t.makeComposer();
    const before = first.footer.outerHTML;
    t.save(A, true);
    t.bar.sync(first, ready(A));
    const second = t.makeComposer();
    t.bar.sync(second, ready(A));
    expect(first.footer.outerHTML).toBe(before);
    expect(covered(second.footer)).toBe(true);
    second.footer.removeAttribute('inert');
    second.footer.style.opacity = '1';
    t.bar.sync(second, ready(A));
    expect(covered(second.footer)).toBe(true);
  });

  it('while switching covers only when one of the chats is protected, and sends nothing', async () => {
    const t = setup();
    const composer = t.makeComposer();
    t.save(A, true);
    t.save(B, false);
    t.bar.sync(composer, ready(A));
    t.type('secure-input', 'bí mật');
    t.bar.sync(composer, { kind: 'switching', ids: [B, A] });
    expect(t.barState()).toBe('switching');
    expect(covered(composer.footer)).toBe(true);
    expect(t.input().readOnly).toBe(true);
    expect(t.input().value).toBe('');
    t.press('Enter');
    t.$('secure-send').click();
    await flush();
    expect(t.call).not.toHaveBeenCalled();
    t.bar.sync(composer, { kind: 'switching', ids: [B, '19:x'] });
    expect(composer.footer.hasAttribute('data-tce-covered')).toBe(false);
    t.bar.sync(composer, ready(A));
    expect(t.input().value).toBe('bí mật');
  });
});

describe('the host', () => {
  it('sits before the box and comes back when the page drops it, with the draft', () => {
    const t = setup();
    const composer = t.makeComposer();
    t.save(A, true);
    t.bar.sync(composer, ready(A));
    expect(t.host.nextElementSibling).toBe(composer.footer);
    t.type('secure-input', 'dở dang');
    t.host.remove();
    t.bar.sync(composer, ready(A));
    expect(t.host.nextElementSibling).toBe(composer.footer);
    expect(t.input().value).toBe('dở dang');
    t.bar.sync(null, { kind: 'unknown' });
    expect(t.host.isConnected).toBe(false);
    t.bar.sync(composer, ready(A));
    expect(t.input().value).toBe('dở dang');
  });

  it.each([true, false])('changes nothing in the DOM on a second sync (enabled: %s)', async (enabled) => {
    const t = setup();
    const composer = t.makeComposer();
    t.save(A, enabled);
    t.bar.sync(composer, ready(A));
    const records: MutationRecord[] = [];
    const options = { subtree: true, childList: true, attributes: true, characterData: true };
    const observer = new MutationObserver((list) => records.push(...list));
    observer.observe(document, options);
    observer.observe(t.root, options);
    t.bar.sync(composer, ready(A));
    t.changed();
    await flush();
    expect(records).toEqual([]);
    t.bar.sync(composer, ready(A, 'Tên khác'));
    await flush();
    // The observer does see changes: only the encrypted input and the "on" text carry the name.
    expect(records.length > 0).toBe(enabled);
    observer.disconnect();
  });

  it('does nothing after destroy', () => {
    const t = setup();
    const composer = t.makeComposer();
    t.save(A, true);
    t.bar.destroy();
    t.bar.sync(composer, ready(A));
    expect(document.querySelector('tce-bar')).toBeNull();
    expect(composer.footer.hasAttribute('inert')).toBe(false);
    expect(t.unprotect).toHaveBeenCalledOnce();
    expect(t.listeners.size).toBe(0);
  });
});
