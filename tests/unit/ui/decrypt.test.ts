// @vitest-environment jsdom
/** The form that opens a pasted message, in the options page and in the stand-alone page. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CryptoApi } from '../../../src/crypto/contract';
import { AppError, describeError, type ErrorCode } from '../../../src/shared/errors';
import type { KeyPairMaterial } from '../../../src/shared/types';
import { encryptedWire, publicKeyWire } from '../../../src/shared/wire';
import { startDecryptPage } from '../../../src/ui/decrypt/page';
import { click, deferred, fail, fill, get, identity, openPage, pageContent, pick, settle, startOptions, text } from './support';

const CODE = `E1{${'QUJD'.repeat(40)}}`;
const PRIVATE = '-----BEGIN PRIVATE KEY-----\nc2VjcmV0\n-----END PRIVATE KEY-----';
const shown = (): string | null => (get('decrypt-result').hidden ? null : text('decrypt-output'));
const refuse = (code: ErrorCode) => () => Promise.reject(new AppError(code));

afterEach(() => vi.unstubAllGlobals());

describe('the section of the options page', () => {
  beforeEach(() => openPage('options'));

  it('shows the text of what was pasted, as text and not as HTML', async () => {
    const { background } = await startOptions({ identity: identity() }, { 'message.decrypt': () => ({ text: 'chào\n<b>An</b>' }) });
    fill('cipher-input', `An 10:32\n${encryptedWire('QUJD'.repeat(40))}\nđã xem`);
    click('decrypt');
    await settle();
    expect(shown()).toBe('chào\n<b>An</b>');
    expect(get('decrypt-output').querySelector('b')).toBeNull();
    expect(background.calls('message.decrypt')).toEqual([{ wire: get<HTMLTextAreaElement>('cipher-input').value }]);
    expect(text('decrypt-error')).toBe('');
  });

  it.each([
    ['nothing', ' \n', 'Hãy dán phần mã'],
    ['plain text', 'chào An', 'Không thấy phần mã nào'],
    ['a public key', publicKeyWire('QUJD'.repeat(80)), 'Đây là public key'],
    ['a private key', PRIVATE, 'Đây là private key'],
    ['too much text', `${CODE}${' '.repeat(200_000)}`, 'quá dài'],
  ])('says what is wrong with %s without asking the background', async (_name, pasted, expected) => {
    const { background } = await startOptions({ identity: identity() });
    fill('cipher-input', pasted);
    click('decrypt');
    await settle();
    expect(text('decrypt-error')).toContain(expected);
    expect(shown()).toBeNull();
    expect(background.calls('message.decrypt')).toEqual([]);
  });

  it('hides a private key pasted here by mistake', async () => {
    await startOptions();
    fill('cipher-input', PRIVATE);
    expect(get('cipher-input').classList.contains('secret')).toBe(true);
    fill('cipher-input', CODE);
    expect(get('cipher-input').classList.contains('secret')).toBe(false);
  });

  it.each(['NOT_FOR_ME', 'NO_IDENTITY', 'CORRUPT'] as const)('explains %s and drops the text from before', async (code) => {
    let answer: () => { text: string } = () => ({ text: 'tin trước' });
    await startOptions({}, { 'message.decrypt': () => answer() });
    fill('cipher-input', CODE);
    click('decrypt');
    await settle();
    expect(shown()).toBe('tin trước');
    answer = fail(code);
    click('decrypt');
    await settle();
    expect(text('decrypt-error')).toContain(describeError(code));
    expect(text('decrypt-error').includes('chép lại cả khối code')).toBe(code === 'CORRUPT');
    expect(pageContent()).not.toContain('tin trước');
  });

  it('does not show an answer that comes after the text was changed', async () => {
    const slow = deferred<{ text: string }>();
    await startOptions({}, { 'message.decrypt': () => slow.promise });
    fill('cipher-input', CODE);
    click('decrypt');
    fill('cipher-input', `${CODE} `);
    slow.resolve({ text: 'ĐẾN-MUỘN' });
    await settle();
    expect(pageContent()).not.toContain('ĐẾN-MUỘN');
  });

  it('starts with Ctrl+Enter and only once', async () => {
    const { background } = await startOptions({}, { 'message.decrypt': () => ({ text: 'x' }) });
    fill('cipher-input', CODE);
    const press = (init: KeyboardEventInit): boolean =>
      get('cipher-input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true, bubbles: true, ...init }));
    expect(press({})).toBe(true);
    expect(press({ ctrlKey: true })).toBe(false);
    press({ ctrlKey: true });
    press({ ctrlKey: true, repeat: true });
    await settle();
    expect(background.calls('message.decrypt')).toHaveLength(1);
    expect(shown()).toBe('x');
  });

  it('copies the text, and selects it when the browser refuses', async () => {
    const writeText = vi.fn(async (_text: string) => undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    await startOptions({}, { 'message.decrypt': () => ({ text: 'nội dung' }) });
    fill('cipher-input', CODE);
    click('decrypt');
    await settle();
    click('copy-output');
    await settle();
    expect(writeText).toHaveBeenCalledExactlyOnceWith('nội dung');
    expect(text('copy-note')).toBe('Đã chép nội dung.');
    writeText.mockRejectedValueOnce(new Error('denied'));
    click('copy-output');
    await settle();
    expect(text('copy-note')).toContain('Không chép được');
    expect(getSelection()?.toString()).toBe('nội dung');
  });
});

describe('the switch for the code block', () => {
  beforeEach(() => openPage('options'));
  const checked = (): string | null => get('code-block').getAttribute('aria-checked');

  it('shows and changes what is stored', async () => {
    const { background, store } = await startOptions();
    expect(get('code-block').getAttribute('role')).toBe('switch');
    expect([checked(), text('code-block-state')]).toEqual(['true', 'Bật']);
    click('code-block');
    await settle();
    expect(background.calls('preferences.set')).toEqual([{ codeBlock: false }]);
    expect(store.preferences).toEqual({ codeBlock: false });
    expect([checked(), text('code-block-state')]).toEqual(['false', 'Tắt']);
    expect(text('status')).toContain('chữ thường');
    click('code-block');
    await settle();
    expect(checked()).toBe('true');
  });

  it('stays as it was when the change is refused, and is not there while nothing is known', async () => {
    await startOptions({}, { 'preferences.set': fail('INTERNAL') });
    click('code-block');
    await settle();
    expect(checked()).toBe('true');
    expect(text('status')).toBe(describeError('INTERNAL'));
    openPage('options');
    await startOptions({}, { 'state.get': fail('INTERNAL') });
    expect(get('code-block').hidden).toBe(true);
  });
});

describe('the stand-alone page', () => {
  const PAIR = { privatePem: PRIVATE } as unknown as KeyPairMaterial;
  type Crypto = Pick<CryptoApi, 'readKeyPair' | 'decryptWire'>;

  function start(overrides: Partial<Crypto> = {}) {
    const crypto = { readKeyPair: vi.fn(async () => PAIR), decryptWire: vi.fn(async () => 'chào An'), ...overrides };
    startDecryptPage(crypto);
    return crypto;
  }
  async function decrypt(): Promise<void> {
    click('decrypt');
    await settle();
  }
  beforeEach(() => openPage('decrypt'));

  it('says that it does not work until its script has started', () => {
    expect(get('notice').hidden).toBe(false);
    start();
    expect(get('notice').hidden).toBe(true);
  });

  it('opens a message with a pasted key', async () => {
    const crypto = start();
    fill('cipher-input', CODE);
    fill('private-pem', PRIVATE);
    await decrypt();
    expect(shown()).toBe('chào An');
    expect(crypto.readKeyPair).toHaveBeenCalledExactlyOnceWith(PRIVATE);
    expect(crypto.decryptWire).toHaveBeenCalledExactlyOnceWith(CODE, [PAIR]);
  });

  it('waits for a key file that is still being read, whatever the name of the file', async () => {
    const crypto = start();
    fill('cipher-input', CODE);
    pick('private-file', new File([PRIVATE], 'khoa-cua-toi'));
    click('decrypt');
    await vi.waitFor(() => expect(shown()).toBe('chào An'));
    expect(crypto.readKeyPair).toHaveBeenCalledExactlyOnceWith(PRIVATE);
    expect(text('file-note')).toBe('Đã đọc file khoa-cua-toi.');
  });

  it('does not go on with the key from before when a file cannot be used', async () => {
    const crypto = start();
    fill('cipher-input', CODE);
    fill('private-pem', PRIVATE);
    pick('private-file', new File([new Uint8Array(200_001)], 'big.pem'));
    await vi.waitFor(() => expect(text('decrypt-error')).toContain('quá lớn'));
    await decrypt();
    expect(text('decrypt-error')).toContain('Hãy chọn file private.pem');
    expect(crypto.decryptWire).not.toHaveBeenCalled();
  });

  it('drops the text as soon as the key is changed', async () => {
    start();
    fill('cipher-input', CODE);
    fill('private-pem', PRIVATE);
    await decrypt();
    fill('private-pem', `${PRIVATE}\n`);
    expect(pageContent()).not.toContain('chào An');
  });

  it.each([
    ['another key', { decryptWire: refuse('NOT_FOR_ME') }, 'private key này không mở được'],
    ['a public key as the key', { readKeyPair: refuse('PUBLIC_KEY_GIVEN') }, describeError('PUBLIC_KEY_GIVEN')],
    ['a key that cannot be read', { readKeyPair: refuse('BAD_PEM') }, describeError('BAD_PEM')],
    ['a damaged message', { decryptWire: refuse('CORRUPT') }, describeError('CORRUPT')],
  ])('explains %s', async (_name, overrides, expected) => {
    start(overrides);
    fill('cipher-input', CODE);
    fill('private-pem', PRIVATE);
    await decrypt();
    expect(text('decrypt-error')).toContain(expected);
    expect(shown()).toBeNull();
  });

  it('forgets the key and the text when the page is left', async () => {
    start();
    fill('cipher-input', CODE);
    fill('private-pem', PRIVATE);
    await decrypt();
    dispatchEvent(new Event('pagehide'));
    expect(pageContent()).not.toMatch(/chào An|c2VjcmV0/);
  });

  it('says why it cannot work where the browser offers no cryptography, and offers nothing', () => {
    vi.stubGlobal('crypto', {});
    const crypto = start();
    expect(get('notice').hidden).toBe(false);
    expect(text('notice')).toContain('không cho giải mã ở địa chỉ này');
    expect([...document.querySelectorAll('button, input, textarea')].every((item) => item.matches(':disabled'))).toBe(true);
    expect(crypto.decryptWire).not.toHaveBeenCalled();
  });
});
