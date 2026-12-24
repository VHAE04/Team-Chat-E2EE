// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { describeError } from '../../../src/shared/errors';
import type { RpcResult } from '../../../src/shared/rpc';
import type { IdentityInfo } from '../../../src/shared/types';
import {
  click, conversation, count, deferred, fail, FP_A, FP_B, FP_C, fullStore, get, identity, openPage, pageContent, pick, settle,
  startOptions as start, text,
} from './support';

const PRIVATE = '-----BEGIN PRIVATE KEY-----\nc2VjcmV0\n-----END PRIVATE KEY-----';
const PUBLIC = '-----BEGIN PUBLIC KEY-----\ncHVibGlj\n-----END PUBLIC KEY-----';

const field = (ref: string) => get<HTMLTextAreaElement>(ref);
const button = (ref: string, index = 0) => get<HTMLButtonElement>(ref, index);

const stored = (own: IdentityInfo): RpcResult<'state.get'> => fullStore({ identity: own });

beforeEach(() => openPage('options'));
afterEach(() => vi.unstubAllGlobals());

describe('own key', () => {
  it('says what to do when there is no key', async () => {
    await start();
    expect(get('identity-empty').hidden).toBe(false);
    expect(get('identity').hidden).toBe(true);
    expect(get('old-keys').hidden).toBe(true);
    expect(get('import-note').hidden).toBe(true);
  });

  it('shows fingerprint, size and date of the key', async () => {
    await start({ identity: identity() });
    expect(get('identity-empty').hidden).toBe(true);
    expect(get('identity').hidden).toBe(false);
    expect(text('identity-fingerprint')).toBe('30F2 32A2 0EA2 BF27 1C5D 88E0 41B7 9A63');
    expect(text('identity-meta')).toContain('3072 bit');
    expect(text('identity-meta')).toContain('20/12/2026');
  });

  it('allows nothing until the data is known, and offers another try after a failure', async () => {
    let broken = true;
    const { background } = await start(
      {},
      { 'state.get': () => (broken ? fail('INTERNAL')() : stored(identity())) },
    );
    expect(text('load-text')).toBe(describeError('INTERNAL'));
    expect(get('identity-empty').hidden).toBe(true);
    for (const ref of ['generate', 'import', 'copy-public', 'download-private']) expect(button(ref).disabled, ref).toBe(true);
    click('generate');
    expect(background.calls('identity.generate')).toEqual([]);

    broken = false;
    click('reload');
    await settle();
    expect(get('load-state').hidden).toBe(true);
    expect(button('generate').disabled).toBe(false);
    expect(text('identity-fingerprint')).toContain('30F2');
  });

  it('reads the data again when the background reports a change', async () => {
    const { background, store } = await start();
    store.identity = identity(FP_B);
    background.stateChanged();
    await settle();
    expect(text('identity-fingerprint')).toContain('AAAA BBBB');
  });

  it('shows the newest data when an older read answers last', async () => {
    const slow = deferred<RpcResult<'state.get'>>();
    let reads = 0;
    const { background } = await start(
      {},
      { 'state.get': () => (++reads === 2 ? slow.promise : stored(identity(FP_C))) },
    );
    background.stateChanged();
    background.stateChanged();
    await settle();
    slow.resolve(stored(identity(FP_B)));
    await settle();
    expect(text('identity-fingerprint')).toContain('1234 5678');
  });
});

describe('creating a key', () => {
  it('uses 3072 bits unless told otherwise', async () => {
    const { background } = await start();
    expect([...get<HTMLSelectElement>('bits').options].map((option) => option.value)).toEqual(['2048', '3072', '4096']);
    click('generate');
    await settle();
    expect(background.calls('identity.generate')).toEqual([{ bits: 3072 }]);
    expect(text('identity-fingerprint')).toContain('1234 5678');
    expect(text('status')).toContain('Đã tạo khoá');
  });

  it('uses the chosen size', async () => {
    const { background } = await start();
    get<HTMLSelectElement>('bits').value = '4096';
    click('generate');
    await settle();
    expect(background.calls('identity.generate')).toEqual([{ bits: 4096 }]);
  });

  it('shows that it runs and starts only once', async () => {
    const running = deferred<IdentityInfo>();
    const { background } = await start({}, { 'identity.generate': () => running.promise });
    click('generate');
    expect(text('generate')).toBe('Đang tạo…');
    expect(text('status')).toContain('Đang tạo khoá');
    background.stateChanged();
    await settle();
    expect(text('generate')).toBe('Đang tạo…');
    expect(button('generate').disabled).toBe(true);
    expect(button('import').disabled).toBe(true);
    get('generate').dispatchEvent(new MouseEvent('click'));
    get('import').dispatchEvent(new MouseEvent('click'));
    running.resolve(identity());
    await settle();
    expect(background.calls('identity.generate')).toHaveLength(1);
    expect(background.calls('identity.import')).toHaveLength(0);
    expect(button('generate').disabled).toBe(false);
    expect(text('generate')).toBe('Tạo khoá');
  });

  it('explains what a new key means before it replaces one', async () => {
    const { background } = await start({ identity: identity() });
    click('generate');
    await settle();
    expect(background.calls('identity.generate')).toEqual([]);
    expect(text('generate-note')).toContain('giữ lại để đọc tin cũ');
    expect(text('generate-note')).toContain('gửi public key mới');
    click('generate');
    await settle();
    expect(background.calls('identity.generate')).toHaveLength(1);
    expect(text('generate-note')).toBe('');
    expect(get('old-keys').hidden).toBe(false);
    expect(text('status')).toContain('gửi public key mới');
  });

  it('does not take a double click as the confirmation', async () => {
    const { background } = await start({ identity: identity() });
    get('generate').dispatchEvent(new MouseEvent('click', { detail: 1 }));
    get('generate').dispatchEvent(new MouseEvent('click', { detail: 2 }));
    await settle();
    expect(background.calls('identity.generate')).toEqual([]);
    get('generate').dispatchEvent(new MouseEvent('click', { detail: 1 }));
    await settle();
    expect(background.calls('identity.generate')).toHaveLength(1);
  });

  it('does not take a held Enter key as the confirmation', async () => {
    await start({ identity: identity() });
    const press = (repeat: boolean) =>
      get('generate').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', repeat, bubbles: true, cancelable: true }));
    expect(press(false)).toBe(true);
    expect(press(true)).toBe(false);
  });

  it('can be cancelled with the button and with Escape', async () => {
    const { background } = await start({ identity: identity() });
    for (const cancel of [
      () => click('cancel'),
      () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })),
    ]) {
      click('generate');
      expect(count('cancel')).toBe(1);
      cancel();
      expect(count('cancel')).toBe(0);
      expect(text('generate')).toBe('Tạo khoá');
    }
    expect(background.calls('identity.generate')).toEqual([]);
  });

  it('reports a failure and can be tried again', async () => {
    await start({}, { 'identity.generate': fail('INTERNAL') });
    click('generate');
    await settle();
    expect(text('status')).toBe(describeError('INTERNAL'));
    expect(get('status').dataset.kind).toBe('error');
    expect(button('generate').disabled).toBe(false);
    expect(text('generate')).toBe('Tạo khoá');
  });
});

describe('importing a key', () => {
  it('sends both keys and leaves no trace of the private key', async () => {
    const { background } = await start();
    field('private-pem').value = PRIVATE;
    field('public-pem').value = PUBLIC;
    click('import');
    await settle();
    expect(background.calls('identity.import')).toEqual([{ privatePem: PRIVATE, publicPem: PUBLIC }]);
    expect(field('private-pem').value).toBe('');
    expect(pageContent()).not.toContain('c2VjcmV0');
    expect(text('status')).toContain('Đã nhập khoá');
    expect(text('identity-meta')).toContain('nhập ngày');
  });

  it('leaves the public key out when its field is blank', async () => {
    const { background } = await start();
    field('private-pem').value = PRIVATE;
    field('public-pem').value = ' \n';
    click('import');
    await settle();
    expect(background.calls('identity.import')).toEqual([{ privatePem: PRIVATE }]);
  });

  it('asks for the private key when it is missing', async () => {
    const { background } = await start();
    click('import');
    await settle();
    expect(background.calls('identity.import')).toEqual([]);
    expect(text('status')).toContain('Hãy dán private key');
  });

  it.each(['BAD_PEM', 'KEY_MISMATCH', 'ENCRYPTED_PEM', 'PUBLIC_KEY_GIVEN', 'WEAK_KEY'] as const)(
    'explains %s and keeps what was typed',
    async (code) => {
      await start({}, { 'identity.import': fail(code) });
      field('private-pem').value = PRIVATE;
      click('import');
      await settle();
      expect(text('status')).toBe(describeError(code));
      expect(field('private-pem').value).toBe(PRIVATE);
    },
  );

  it('masks a private key typed in the public field and removes it when the import fails', async () => {
    await start({}, { 'identity.import': fail('PUBLIC_KEY_GIVEN') });
    field('private-pem').value = PUBLIC;
    field('public-pem').value = PRIVATE;
    field('public-pem').dispatchEvent(new Event('input'));
    expect(field('public-pem').classList.contains('secret')).toBe(true);
    click('import');
    await settle();
    expect(text('status')).toBe(describeError('PUBLIC_KEY_GIVEN'));
    expect(pageContent()).not.toContain('c2VjcmV0');
    expect(field('public-pem').classList.contains('secret')).toBe(false);
  });

  it('says who needs the new public key when a key is replaced, and not when it is the same key', async () => {
    const { store } = await start({ identity: identity(FP_A) });
    expect(get('import-note').hidden).toBe(false);
    expect(text('import-note')).toContain('sau đó hãy nhập lại khoá hiện tại');
    field('private-pem').value = PRIVATE;
    click('import');
    await settle();
    expect(store.identity?.fingerprint).toBe(FP_C);
    // Not "to everybody": after restoring a backup most people have this key already.
    expect(text('status')).toContain('gửi public key mới cho những ai chưa có');
    field('private-pem').value = PRIVATE;
    click('import');
    await settle();
    expect(text('status')).toContain('khoá bạn đang dùng');
  });

  it('reads keys from files', async () => {
    const { background } = await start();
    pick('private-file', new File([PRIVATE], 'private.pem'));
    expect(button('import').disabled).toBe(true);
    await vi.waitFor(() => expect(button('import').disabled).toBe(false));
    pick('public-file', new File([PUBLIC], 'PUBLIC.PEM'));
    await vi.waitFor(() => expect(field('public-pem').value).toBe(PUBLIC));
    await vi.waitFor(() => expect(button('import').disabled).toBe(false));
    click('import');
    await settle();
    expect(background.calls('identity.import')).toEqual([{ privatePem: PRIVATE, publicPem: PUBLIC }]);
  });

  it.each([
    ['a wrong extension', new File([PRIVATE], 'key.exe'), 'Chỉ nhận file'],
    ['a file that is too large', new File([new Uint8Array(200_001)], 'big.pem'), 'quá lớn'],
  ])('refuses %s', async (_name, file, message) => {
    await start();
    pick('private-file', file);
    await vi.waitFor(() => expect(text('status')).toContain(message));
    expect(field('private-pem').value).toBe('');
  });

  it('accepts a file of exactly 200 kB', async () => {
    await start();
    pick('private-file', new File(['x'.repeat(200_000)], 'edge.key'));
    await vi.waitFor(() => expect(field('private-pem').value).toHaveLength(200_000));
  });

  it('never puts a private key file in the public field', async () => {
    await start();
    pick('public-file', new File([PRIVATE], 'private.pem'));
    await vi.waitFor(() => expect(text('status')).toBe(describeError('PRIVATE_KEY_GIVEN')));
    expect(pageContent()).not.toContain('c2VjcmV0');
  });
});

describe('saved chats', () => {
  it('says how chats get here when there are none', async () => {
    await start();
    expect(get('conversation-empty').hidden).toBe(false);
    expect(count('conversation-toggle')).toBe(0);
  });

  it('shows names as text, never as HTML', async () => {
    const title = '<img src=x onerror="alert(1)"><b>An</b>';
    await start({ conversations: [conversation('1', { title })] });
    expect(get('conversation-empty').hidden).toBe(true);
    expect(text('conversation-list')).toContain(title);
    expect(text('conversation-list')).toContain('AAAA BBBB CCCC');
    expect(get('conversation-list').querySelector('img, b')).toBeNull();
  });

  it('turns encryption on and off', async () => {
    const { background } = await start({ conversations: [conversation('1'), conversation('2')] });
    const state = () => [0, 1].map((index) => get('conversation-toggle', index).getAttribute('aria-checked'));
    expect(get('conversation-toggle').getAttribute('role')).toBe('switch');
    expect(state()).toEqual(['false', 'false']);
    click('conversation-toggle', 1);
    await settle();
    expect(state()).toEqual(['false', 'true']);
    click('conversation-toggle', 1);
    await settle();
    expect(state()).toEqual(['false', 'false']);
    const ref = { id: '2', title: 'Chat 2' };
    expect(background.calls('conversation.setEnabled')).toEqual([
      { conversation: ref, enabled: true },
      { conversation: ref, enabled: false },
    ]);
  });

  it('leaves the switch as it was when the change is refused', async () => {
    await start({ conversations: [conversation('1', { recipients: [] })] }, { 'conversation.setEnabled': fail('NO_RECIPIENT') });
    click('conversation-toggle');
    await settle();
    expect(get('conversation-toggle').getAttribute('aria-checked')).toBe('false');
    expect(text('status')).toBe(describeError('NO_RECIPIENT'));
  });

  it('keeps the keyboard focus on the switch that was used', async () => {
    await start({ conversations: [conversation('1'), conversation('2')] });
    get('conversation-toggle', 1).focus();
    click('conversation-toggle', 1);
    await settle();
    expect(document.activeElement).toBe(get('conversation-toggle', 1));
  });

  it('deletes a chat after a second click', async () => {
    const { background } = await start({ conversations: [conversation('1'), conversation('2')] });
    click('conversation-delete');
    expect(text('conversation-list')).toContain('mã hoá sẽ tắt');
    expect(background.calls('conversation.delete')).toEqual([]);
    // The waiting step belongs to its chat, also when the list is read again in between.
    background.stateChanged();
    await settle();
    expect(text('conversation-delete', 0)).toBe('Tôi hiểu, xoá');
    click('conversation-delete');
    await settle();
    expect(background.calls('conversation.delete')).toEqual([{ conversationId: '1' }]);
    expect(count('conversation-delete')).toBe(1);
  });
});
