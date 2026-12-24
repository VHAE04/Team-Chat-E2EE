// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppError, describeError } from '../../../src/shared/errors';
import { formatFingerprint } from '../../../src/shared/fingerprint';
import { cryptoApi } from '../../../src/crypto';
import { publicKeyWire, wireLines } from '../../../src/shared/wire';
import { LEGACY_KEY, LEGACY_KEY_MESSAGE } from '../reader/legacy';
import { A, B, flush, identity, key, ready, setup } from './harness';

afterEach(() => void vi.useRealTimers());

const PEM = '-----BEGIN PUBLIC KEY-----\nAAAA\n-----END PUBLIC KEY-----';

function open(recipients = [key('1')], type: 'direct' | 'group' = 'direct', trusted = true) {
  const t = setup({ trusted });
  if (recipients.length) t.save(A, false, recipients);
  const composer = t.makeComposer();
  t.bar.sync(composer, ready(A, 'An', type));
  t.$('open-keys').click();
  const choose = async (file: File) => {
    Object.defineProperty(t.$('key-file'), 'files', { value: [file], configurable: true });
    t.$('key-file').dispatchEvent(new Event('change'));
    await flush();
    await flush();
  };
  return { ...t, composer, choose, keyBox: () => t.$<HTMLTextAreaElement>('key-input') };
}

describe('opening and closing', () => {
  it('opens with the button, closes with Escape and gives the focus back', () => {
    const t = open();
    expect(t.shown('key-panel')).toBe(true);
    expect(t.$('open-keys').getAttribute('aria-expanded')).toBe('true');
    expect(t.root.activeElement).toBe(t.$('key-input'));
    t.press('Escape', { isComposing: true });
    expect(t.shown('key-panel')).toBe(true);
    t.press('Escape');
    expect(t.shown('key-panel')).toBe(false);
    expect(t.$('open-keys').getAttribute('aria-expanded')).toBe('false');
    expect(t.root.activeElement).toBe(t.$('open-keys'));
  });

  it('forgets a typed key when another chat opens, not when the page flickers', () => {
    const t = open();
    t.type('key-input', PEM);
    t.bar.sync(t.composer, { kind: 'switching', ids: [A, B] });
    expect(t.shown('key-panel')).toBe(false);
    t.bar.sync(t.composer, ready(A));
    expect(t.shown('key-panel')).toBe(true);
    expect(t.keyBox().value).toBe(PEM);
    t.bar.sync(t.composer, ready(B));
    expect(t.shown('key-panel')).toBe(false);
    t.$('open-keys').click();
    expect(t.keyBox().value).toBe('');
  });
});

describe('the check of the page without a chat', () => {
  const unknown = { kind: 'unknown' } as const;
  function lost(before?: ReturnType<typeof ready>) {
    vi.useFakeTimers();
    const t = setup();
    t.save(A, false);
    const composer = t.makeComposer();
    if (before) t.bar.sync(composer, before);
    return {
      ...t,
      composer,
      lose() {
        t.bar.sync(composer, unknown);
        vi.advanceTimersByTime(3100);
      },
    };
  }
  const onlyCheck = (t: ReturnType<typeof setup>) => {
    expect(['diagnose', 'diagnose-result'].map(t.shown)).toEqual([true, true]);
    expect(['key-input', 'key-file', 'save-key', 'key-list'].map(t.shown)).toEqual([false, false, false, false]);
    expect([...t.root.querySelectorAll('.link, .hint')].filter((e) => !e.closest('[hidden]'))).toEqual([]);
  };

  it.each(['unknown', 'no-identity'])('opens in the state %s and shows nothing else', (state) => {
    const t = lost();
    if (state === 'unknown') t.lose();
    else {
      t.state.identity = null;
      t.bar.sync(t.composer, ready(A));
    }
    expect(t.barState()).toBe(state);
    expect(t.$('open-keys').textContent).toBe('Kiểm tra');
    expect(t.shown('open-keys')).toBe(true);
    expect(t.shown('key-panel')).toBe(false);
    t.$('open-keys').click();
    onlyCheck(t);
    expect(t.$('open-keys').getAttribute('aria-expanded')).toBe('true');
    t.$('diagnose').click();
    expect(t.$('diagnose-result').children).toHaveLength(2);
    t.press('Escape');
    expect(t.shown('key-panel')).toBe(false);
    expect(t.root.activeElement).toBe(t.$('open-keys'));
  });

  it('closes when a chat is recognised, also the one that was open before', () => {
    const t = lost(ready(A));
    for (const id of [B, A, A]) {
      t.lose();
      t.$('open-keys').click();
      expect(t.shown('key-panel')).toBe(true);
      t.bar.sync(t.composer, ready(id));
      expect(t.shown('key-panel')).toBe(false);
      expect(t.$('open-keys').getAttribute('aria-expanded')).toBe('false');
    }
  });

  it('does not open by itself because the keys of a chat were open', () => {
    const t = lost(ready(A));
    t.$('open-keys').click();
    t.type('key-input', PEM);
    t.lose();
    expect(t.shown('status')).toBe(true);
    expect(t.shown('key-panel')).toBe(false);
    // Looking at the check in between does not cost the user the typed key.
    t.$('open-keys').click();
    t.$('open-keys').click();
    t.bar.sync(t.composer, ready(A));
    expect(t.shown('key-panel')).toBe(true);
    expect(t.$<HTMLTextAreaElement>('key-input').value).toBe(PEM);
    t.state.identity = null;
    t.changed();
    expect(t.barState()).toBe('no-identity');
    expect(t.shown('key-panel')).toBe(false);
  });

  it.each([{ kind: 'switching', ids: [A, B] } as const, { kind: 'preview' } as const])('is closed for good by $kind', (next) => {
    const t = lost();
    t.lose();
    t.$('open-keys').click();
    t.bar.sync(t.composer, next);
    expect(t.shown('key-panel')).toBe(false);
    t.lose();
    expect(t.shown('key-panel')).toBe(false);
  });

  it('starts without the result of an earlier check', () => {
    const t = lost(ready(A));
    t.$('open-keys').click();
    t.$('diagnose').click();
    t.lose();
    t.$('open-keys').click();
    expect(t.$('diagnose-result').children).toHaveLength(0);
  });
});

describe('saving', () => {
  it('saves the first key with one click', async () => {
    const t = open([]);
    t.type('key-input', PEM);
    t.$('save-key').click();
    await flush();
    expect(t.calls('conversation.saveKeys')).toEqual([
      { conversation: { id: A, title: 'An' }, text: PEM, mode: 'replace' },
    ]);
    expect(t.keyBox().value).toBe('');
    expect(t.$('key-list').textContent).toContain(formatFingerprint('2'.repeat(64)));
    expect(t.barState()).toBe('off');
  });

  it('replaces a key only with a second, separate click on the same text', async () => {
    const t = open();
    const saves = () => t.calls('conversation.saveKeys').length;
    t.type('key-input', PEM);
    t.$('save-key').click();
    await flush();
    expect(saves()).toBe(0);
    expect(t.$('save-key').textContent).toBe('Thay khoá đang lưu');
    expect(t.$('key-error').textContent).not.toBe('');

    t.type('key-input', `${PEM}\n#`);
    expect(t.$('save-key').textContent).toBe('Lưu khoá');
    t.$('save-key').click();
    t.$('save-key').dispatchEvent(new MouseEvent('click', { detail: 2 }));
    await flush();
    expect(saves()).toBe(0);

    t.$('save-key').click();
    await flush();
    expect(saves()).toBe(1);
  });

  it('asks again when the saved key changed after the warning', async () => {
    const t = open();
    t.type('key-input', PEM);
    t.$('save-key').click();
    t.save(A, false, [key('9')]);
    t.changed();
    t.$('save-key').click();
    await flush();
    expect(t.calls('conversation.saveKeys')).toEqual([]);
  });

  it('adds keys in a group with one click', async () => {
    const t = open([key('1')], 'group');
    t.type('key-input', PEM + PEM);
    t.$('save-key').click();
    await flush();
    expect(t.calls('conversation.saveKeys')).toMatchObject([{ mode: 'add', text: PEM + PEM }]);
  });

  it('shows why a key was refused and keeps the text', async () => {
    const t = open([]);
    t.answers['conversation.saveKeys'] = () => Promise.reject(new AppError('BAD_PEM'));
    t.type('key-input', 'abc');
    t.$('save-key').click();
    await flush();
    expect(t.$('key-error').textContent).toBe(describeError('BAD_PEM'));
    expect(t.keyBox().value).toBe('abc');
  });

  it('never passes a private key on', async () => {
    const t = open([]);
    t.type('key-input', '-----BEGIN PRIVATE KEY-----\nAAAA');
    t.$('save-key').click();
    await flush();
    expect(t.call).not.toHaveBeenCalled();
    expect(t.$('key-error').textContent).toBe(describeError('PRIVATE_KEY_GIVEN'));
    expect(t.keyBox().value).toBe('');
  });

  it('ignores clicks made by a script, on save and on remove', async () => {
    const t = open([key('1')], 'group', false);
    t.type('key-input', PEM);
    t.$('save-key').click();
    t.$('remove-key').click();
    await flush();
    expect(t.call).not.toHaveBeenCalled();
  });
});

describe('what a user copies out of a chat', () => {
  const message = publicKeyWire(LEGACY_KEY.spki);
  const { marker, code } = wireLines(message);

  /** Saves with the code that reads keys in the background, so that both ends are tried together. */
  function openForReal(type: 'direct' | 'group' = 'direct') {
    const t = open([], type);
    t.answers['conversation.saveKeys'] = async ({ conversation, text }: { conversation: { id: string }; text: string }) => {
      const keys = await cryptoApi.readPublicKeys(text);
      return t.save(conversation.id, false, keys.map((info) => ({ ...info, addedAt: 1 })));
    };
    const saveKey = async (text: string) => {
      t.type('key-input', text);
      t.$('save-key').click();
      await vi.waitFor(() => expect(t.$('save-key').getAttribute('aria-disabled')).toBeNull());
    };
    return { ...t, saveKey, saved: () => t.conversations.get(A)?.recipients.map((key) => key.fingerprint) };
  }

  it.each([
    ['the text of the code block', code],
    ['that text with spaces and invisible characters', ` \u200b${code}\ufeff\n`],
    ['that text on several lines', code.replace(/.{76}/g, '$&\n')],
    ['the text of the code block with its line number', `1 ${code}`],
    ['the whole message', message],
    ['the whole message on one line', `${marker} ${code}`],
    ['the message with the lines Teams copies with it', `[10:32] An\n${marker}\nPlain text\n${code}\n`],
    ['a message of version 1.0', LEGACY_KEY_MESSAGE],
    ['PEM text', cryptoApi.publicKeyToPem(LEGACY_KEY)],
  ])('saves the key from %s', async (_name, text) => {
    for (const type of ['direct', 'group'] as const) {
      const t = openForReal(type);
      await t.saveKey(text);
      expect(t.$('key-error').textContent).toBe('');
      expect(t.saved()).toEqual([LEGACY_KEY.fingerprint]);
      expect(t.keyBox().value).toBe('');
    }
  });

  it.each([
    ['an encrypted message', 'E1{QUFB}'],
    ['a key that is cut off', code.slice(0, -40)],
    ['only the marker', marker],
  ])('says that %s is no key, and keeps the text', async (_name, text) => {
    const t = openForReal();
    await t.saveKey(text);
    expect(t.$('key-error').textContent).toBe(describeError('BAD_PEM'));
    expect(t.saved()).toBeUndefined();
    expect(t.keyBox().value).toBe(text);
  });
});

describe('files', () => {
  it('puts a key file in the box without saving it', async () => {
    const t = open([]);
    await t.choose(new File([`${PEM}\n`], 'an.PEM'));
    expect(t.keyBox().value).toBe(PEM);
    expect(t.call).not.toHaveBeenCalled();
  });

  it.each([
    ['a large file', new File(['a'.repeat(201 * 1024)], 'a.pem'), 'quá lớn'],
    ['another type', new File([PEM], 'a.exe'), '.pem'],
    ['a private key', new File(['-----BEGIN RSA PRIVATE KEY-----'], 'a.pem'), 'private key'],
  ])('refuses %s', async (_name, file, reason) => {
    const t = open([]);
    await t.choose(file);
    expect(t.keyBox().value).toBe('');
    expect(t.$('key-error').textContent).toContain(reason);
  });
});

describe('saved keys', () => {
  it('lists fingerprints and warns about the user\'s own key', () => {
    const t = open([key('1'), identity as never], 'group');
    const rows = Array.from(t.$('key-list').children, (row) => row.textContent);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toContain(formatFingerprint('1'.repeat(64)));
    expect(rows[0]).not.toContain('Đây cũng là public key của bạn');
    expect(rows[1]).toContain('Đây cũng là public key của bạn');
  });

  it('removes one, and says so when that turned encryption off', async () => {
    const t = open();
    t.save(A, true);
    t.changed();
    t.$('remove-key').click();
    await flush();
    expect(t.calls('conversation.removeKey')).toEqual([{ conversationId: A, fingerprint: '1'.repeat(64) }]);
    expect(t.toast.mock.calls.at(-1)![0]).toContain('mã hoá đã tắt');
    expect(t.barState()).toBe('no-recipient');
  });
});

describe('diagnostics', () => {
  it('lists the checks in words and copies them', async () => {
    const t = open();
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    t.$('diagnose').click();
    const rows = Array.from(t.$('diagnose-result').children, (row) => row.textContent);
    expect(rows).toEqual(['✓ Ô soạn tin: 1', '✗ Nút gửi']);
    const copy = [...t.root.querySelectorAll('button')].find((button) => button.textContent === 'Sao chép kết quả')!;
    copy.click();
    await flush();
    expect(writeText).toHaveBeenCalledWith('✓ Ô soạn tin: 1\n✗ Nút gửi');
  });
});
