// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { ConversationStatus } from '../../../src/content/contracts';
import { AppError, describeError } from '../../../src/shared/errors';
import { formatFingerprint } from '../../../src/shared/fingerprint';
import { CHAT, deferred, html, KEY_WIRE, message, OTHER_KEY, ref, setup, settle, textOf, THEIR_KEY } from './support';

const SAVED = 'Đã lưu khoá. Bật mã hoá ở thanh phía trên ô soạn tin.';
const IN_USE = 'Đang dùng khoá này cho cuộc chat này.';
const MINE = 'Đây là public key của bạn.';
const SENT = 'Khoá này do bạn gửi đi, không phải khoá của người kia.';
const SHARED = 'Khoá này trùng với khoá của bạn: chỉ người có cùng private key mới đọc được.';
const group: ConversationStatus = { kind: 'ready', id: '19:g@thread.v2', title: 'Nhóm', type: 'group' };

interface Options {
  mine?: boolean;
  sentByUser?: boolean;
  status?: ConversationStatus;
  saved?: (typeof THEIR_KEY)[];
  trustClicks?: boolean;
  loaded?: boolean;
  save?: () => unknown;
}

async function card(options: Options = {}) {
  const page = setup(
    {
      'publicKey.inspect': () => ({ keys: [{ ...THEIR_KEY, mine: options.mine === true }] }),
      'conversation.saveKeys': options.save ?? (() => ({})),
    },
    options,
  );
  if (options.saved) page.settings.save(CHAT, options.saved);
  if (options.loaded === false) page.settings.view.loaded = false;
  const { content, bubble } = message(`<p>${html(KEY_WIRE)}</p>`, options);
  page.reader.scan(document);
  await settle();
  const button = () => ref(content, 'use-key') as HTMLButtonElement;
  const saves = () => page.call.mock.calls.filter(([method]) => method === 'conversation.saveKeys').map(([, p]) => p);
  const status = () => textOf(content, 'key-status');
  return { ...page, content, bubble, button, saves, status };
}

describe('a public key message', () => {
  it('shows the fingerprint, and saves the key only after a click', async () => {
    const c = await card();
    expect(c.call).toHaveBeenCalledWith('publicKey.inspect', { text: KEY_WIRE });
    expect(c.bubble.getAttribute('data-tce-frame')).toBe('key');
    expect(textOf(c.content, 'key-fingerprint')).toBe(formatFingerprint(THEIR_KEY.fingerprint));
    expect(c.button().textContent).toBe('Dùng khoá này cho cuộc chat này');
    expect(c.saves()).toEqual([]);
    c.button().click();
    await settle();
    expect(c.saves()).toEqual([{ conversation: { id: CHAT, title: 'Lan' }, text: KEY_WIRE, mode: 'replace' }]);
    expect(c.status()).toBe(SAVED);
    expect(c.button().hidden).toBe(true);
  });

  it('adds the key in a group', async () => {
    const c = await card({ status: group });
    expect(c.button().textContent).toBe('Thêm khoá này');
    c.button().click();
    await settle();
    expect(c.saves()).toEqual([{ conversation: { id: group.id, title: 'Nhóm' }, text: KEY_WIRE, mode: 'add' }]);
  });

  it('adds a key beside another one in a group without a warning', async () => {
    const c = await card({ status: { ...group, id: CHAT }, saved: [OTHER_KEY] });
    expect(c.status()).toBe('');
    c.button().click();
    await settle();
    expect(c.saves()).toMatchObject([{ mode: 'add' }]);
  });

  it.each([
    ['the user\'s own key', true, MINE],
    ['any other key, such as their own from before a reinstall', false, SENT],
  ])('offers nothing in a message the user sent, for %s', async (_name, mine, text) => {
    const c = await card({ mine, sentByUser: true });
    expect(c.status()).toBe(text);
    expect(c.button().hidden).toBe(true);
    c.button().click();
    await settle();
    expect(c.saves()).toEqual([]);
  });

  it('offers nothing in a message the user sent, whatever chat is open and whatever key is saved', async () => {
    const c = await card({ sentByUser: true, status: { kind: 'unknown' }, saved: [OTHER_KEY] });
    c.reader.update({ kind: 'ready', id: CHAT, title: 'Lan', type: 'direct' });
    expect(c.status()).toBe(SENT);
    expect(c.button().hidden).toBe(true);
  });

  it('can be accepted from the other person when it is also the user\'s own, with a note', async () => {
    const c = await card({ mine: true });
    expect(c.status()).toBe(SHARED);
    expect(c.button().textContent).toBe('Dùng khoá này cho cuộc chat này');
    c.button().click();
    await settle();
    expect(c.saves()).toEqual([{ conversation: { id: CHAT, title: 'Lan' }, text: KEY_WIRE, mode: 'replace' }]);
    expect(c.status()).toBe(SAVED);
  });

  it('says when the key is already in use', async () => {
    const c = await card({ saved: [THEIR_KEY] });
    expect(c.status()).toBe(IN_USE);
    expect(c.button().hidden).toBe(true);
  });

  it('ignores clicks made by a script', async () => {
    const c = await card({ trustClicks: false });
    c.button().click();
    c.button().dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await settle();
    expect(c.saves()).toEqual([]);
  });

  it('shows a message without exactly one readable key as a failure', async () => {
    const { reader } = setup({ 'publicKey.inspect': () => ({ keys: [] }) });
    const { content, bubble } = message(`<p>${html(KEY_WIRE)}</p>`);
    reader.scan(document);
    await settle();
    expect(bubble.getAttribute('data-tce-frame')).toBe('error');
    expect(textOf(content, 'message-error')).toBe(describeError('CORRUPT'));
  });
});

describe('replacing a saved key', () => {
  it('warns and needs two clicks', async () => {
    const c = await card({ saved: [OTHER_KEY] });
    expect(c.status()).toContain('khác với khoá đang lưu');
    expect(c.status()).toContain('giả làm');
    // The usual reason comes first: this is the card from before the other person changed their key.
    expect(c.status()!.indexOf('khoá cũ mà họ đã thay')).toBeGreaterThan(0);
    expect(c.status()!.indexOf('khoá cũ mà họ đã thay')).toBeLessThan(c.status()!.indexOf('giả làm'));
    c.button().click();
    await settle();
    expect(c.saves()).toEqual([]);
    expect(c.button().textContent).toBe('Thay khoá đang lưu');
    c.button().click();
    await settle();
    expect(c.saves()).toMatchObject([{ mode: 'replace' }]);
  });

  it('does not take a double click for two decisions', async () => {
    const c = await card({ saved: [OTHER_KEY] });
    c.button().dispatchEvent(new MouseEvent('click', { detail: 1 }));
    c.button().dispatchEvent(new MouseEvent('click', { detail: 2 }));
    await settle();
    expect(c.saves()).toEqual([]);
  });

  it('starts over when the open chat changes between the clicks', async () => {
    const c = await card({ saved: [OTHER_KEY] });
    c.button().click();
    c.chat.status = { kind: 'ready', id: '19:other@unq.gbl.spaces', title: 'Khác', type: 'direct' };
    c.button().click();
    await settle();
    expect(c.saves()).toEqual([]);
    expect(c.status()).toContain('vừa thay đổi');
    expect(c.button().textContent).toBe('Dùng khoá này cho cuộc chat này');
  });
});

describe('when saving is not possible', () => {
  it.each<[string, ConversationStatus]>([
    ['switching', { kind: 'switching', ids: ['a', 'b'] }],
    ['preview', { kind: 'preview' }],
    ['unknown', { kind: 'unknown' }],
  ])('says so and saves nothing while the chat is %s', async (_name, status) => {
    const c = await card({ status });
    c.button().click();
    await settle();
    expect(c.saves()).toEqual([]);
    expect(c.status()).toContain('Chưa xác định được cuộc chat');
  });

  it('saves nothing before the saved keys are known, because one might be replaced unseen', async () => {
    const c = await card({ loaded: false, saved: [OTHER_KEY] });
    c.button().click();
    await settle();
    expect(c.saves()).toEqual([]);
    expect(c.status()).toContain('Chưa đọc xong');
    c.settings.view.loaded = true;
    c.settings.notify();
    expect(c.status()).toContain('khác với khoá đang lưu');
  });

  it('shows the reason and lets the user try again', async () => {
    let fail = true;
    const c = await card({
      save: () => {
        if (fail) throw new AppError('TOO_MANY_KEYS');
        return {};
      },
    });
    c.button().click();
    await settle();
    expect(c.status()).toBe(describeError('TOO_MANY_KEYS'));
    fail = false;
    c.button().click();
    await settle();
    expect(c.status()).toBe(SAVED);
  });

  it('saves once when clicked again while saving', async () => {
    const answer = deferred<unknown>();
    const c = await card({ save: () => answer.promise });
    c.button().click();
    c.button().dispatchEvent(new MouseEvent('click'));
    answer.resolve({});
    await settle();
    expect(c.saves()).toHaveLength(1);
  });
});

describe('the card follows', () => {
  it('the settings: used, removed, replaced by another key', async () => {
    const c = await card();
    c.settings.save(CHAT, [THEIR_KEY]);
    c.settings.notify();
    expect(c.status()).toBe(IN_USE);
    c.settings.save(CHAT, []);
    c.settings.notify();
    expect(c.button().hidden).toBe(false);
    c.settings.save(CHAT, [OTHER_KEY]);
    c.settings.notify();
    expect(c.status()).toContain('khác với khoá đang lưu');
  });

  it.each([
    ['before', true],
    ['after', false],
  ])('a key removed later, when the settings showed it %s the answer', async (_name, early) => {
    const c: Awaited<ReturnType<typeof card>> = await card({
      save: () => {
        c.settings.save(CHAT, [THEIR_KEY]);
        if (early) c.settings.notify();
        return {};
      },
    });
    c.button().click();
    await settle();
    expect(c.status()).toBe(SAVED);
    c.settings.save(CHAT, [THEIR_KEY], true);
    c.settings.notify();
    expect(c.status()).toBe(IN_USE);
    c.settings.save(CHAT, []);
    c.settings.notify();
    expect(c.status()).toBe('');
    expect(c.button().hidden).toBe(false);
  });

  it('the open chat it is told about, without searching the page itself', async () => {
    const c = await card({ status: { kind: 'switching', ids: ['a', CHAT] }, saved: [THEIR_KEY] });
    for (let i = 0; i < 9; i++) message(`<p>${html(KEY_WIRE)}</p>`);
    c.reader.scan(document);
    await settle();
    c.conversation.mockClear();
    c.reader.scan(document);
    c.reader.update({ kind: 'ready', id: CHAT, title: 'Lan', type: 'direct' });
    expect(textOf(c.content, 'key-status')).toBe(IN_USE);
    c.reader.update({ kind: 'ready', id: '19:other@unq.gbl.spaces', title: 'Khác', type: 'direct' });
    expect(c.status()).toBe('');
    expect(c.button().hidden).toBe(false);
    expect(c.conversation).not.toHaveBeenCalled();
  });

  it('a change of the settings with one search for all cards', async () => {
    const c = await card();
    for (let i = 0; i < 9; i++) message(`<p>${html(KEY_WIRE)}</p>`);
    c.reader.scan(document);
    await settle();
    c.conversation.mockClear();
    c.settings.save(CHAT, [THEIR_KEY]);
    c.settings.notify();
    expect(c.status()).toBe(IN_USE);
    expect(c.conversation).toHaveBeenCalledTimes(1);
  });

  it('the page and not the last update when it is clicked', async () => {
    const c = await card();
    c.chat.status = { kind: 'ready', id: '19:other@unq.gbl.spaces', title: 'Khác', type: 'direct' };
    c.button().click();
    await settle();
    expect(c.saves()).toEqual([]);
    expect(c.status()).toContain('vừa thay đổi');
  });

  it.each([
    ['sent by the other person', false, SHARED, false],
    ['sent by the user', true, MINE, true],
  ])('the user\'s identity, when the key was %s', async (_name, sentByUser, text, hidden) => {
    const c = await card({ sentByUser });
    c.settings.setIdentity(THEIR_KEY.fingerprint);
    c.settings.notify();
    expect(c.status()).toBe(text);
    expect(c.button().hidden).toBe(hidden);
  });
});
