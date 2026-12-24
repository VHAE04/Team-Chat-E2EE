import { randomBytes } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { cryptoApi } from '../../../src/crypto/index';
import { MAX_WIRE_CHARS } from '../../../src/shared/constants';
import { publicKeyWire } from '../../../src/shared/wire';
import {
  bodyOf,
  entry,
  expectCode,
  LEGACY_PREFIX,
  legacyWireOf,
  material,
  open,
  orphanPublicKey,
  PREFIX,
  publicInfo,
  rsaPair,
  seal,
  sha256,
  spkiDer,
  wireOf,
  wrapFor,
} from './fixtures';

const alice = rsaPair();
const bob = rsaPair();
const eve = rsaPair();
const aliceKey = material(alice);
const bobKey = material(bob);
const eveKey = material(eve);

const TEXTS = [
  'Chào bạn, mình gửi mật khẩu nhé: Trường Đại học Bách khoa',
  'Dòng một\nDòng hai\r\n\n\tthụt vào  ',
  '👩‍👩‍👧‍👦 🇻🇳 👍🏽',
  '<@@#@!#$@>E1 trong nội dung <b>&amp;</b>',
  `${PREFIX}QUJD} trong nội dung`,
  '\ufeffcó BOM ở đầu',
  'e\u0301 khác é',
  '.',
];

describe('format E1', () => {
  it('writes what node:crypto opens from the description', async () => {
    for (const text of TEXTS) {
      const wire = await cryptoApi.encryptText(text, [bobKey, aliceKey]);
      for (const pair of [alice, bob]) expect(open(wire, pair)).toMatchObject({ text, count: 2 });
    }
  });

  it('opens what node:crypto wrote from the description', async () => {
    for (const text of TEXTS) {
      const wire = seal(text, { recipients: [bob.publicKey, alice.publicKey] });
      expect(await cryptoApi.decryptWire(wire, [aliceKey])).toBe(text);
      expect(await cryptoApi.decryptWire(wire, [bobKey])).toBe(text);
    }
  });

  it('opens what 1.0.x wrote, which has another marker and no braces', async () => {
    for (const text of TEXTS) {
      const wire = seal(text, { recipients: [bob.publicKey, alice.publicKey], write: legacyWireOf });
      expect(wire).toMatch(/^<@@#@!#\$@>E1[A-Za-z0-9+/]+={0,2}$/);
      for (const key of [aliceKey, bobKey]) expect(await cryptoApi.decryptWire(wire, [key])).toBe(text);
      const pasted = `Nguyễn Văn An 14:05\n${wire.replace(/.{76}/g, '$&\n')}\nBình 14:06\nok`;
      expect(await cryptoApi.decryptWire(pasted, [aliceKey])).toBe(text);
    }
  });

  it('only differs from 1.0.x in the text around the base64', async () => {
    const wire = await cryptoApi.encryptText('như cũ', [aliceKey]);
    expect(await cryptoApi.decryptWire(legacyWireOf(bodyOf(wire)), [aliceKey])).toBe('như cũ');
  });

  it('uses a new key and nonce for every message', async () => {
    const wires = await Promise.all(Array.from({ length: 5 }, () => cryptoApi.encryptText('như nhau', [aliceKey])));
    const opened = wires.map((wire) => open(wire, alice));
    expect(new Set(opened.map(({ aesKey }) => aesKey.toString('hex'))).size).toBe(5);
    expect(new Set(opened.map(({ nonce }) => nonce.toString('hex'))).size).toBe(5);
    expect(opened[0]!.aesKey).toHaveLength(32);
  });
});

describe('encryptText', () => {
  it('counts a repeated key once', async () => {
    const wire = await cryptoApi.encryptText('a', [aliceKey, bobKey, { ...aliceKey }, bobKey]);
    expect(open(wire, alice).count).toBe(2);
  });

  it('encrypts for 20 recipients and the sender, and for no more', async () => {
    const others = Array.from({ length: 21 }, () => publicInfo(orphanPublicKey()));
    const wire = await cryptoApi.encryptText('cả nhóm', [...others.slice(1), aliceKey]);
    expect(await cryptoApi.decryptWire(wire, [aliceKey])).toBe('cả nhóm');
    await expectCode(cryptoApi.encryptText('cả nhóm', [...others, aliceKey]), 'TOO_MANY_KEYS');
  });

  it('refuses text without a visible character', async () => {
    for (const text of ['', ' ', '\n\t\r\n', '\u00a0\u3000', '\u200b\u2060\ufeff', '\u00ad', '\u2800', '\u3164', '\0']) {
      await expectCode(cryptoApi.encryptText(text, [aliceKey]), 'EMPTY');
    }
  });

  it('refuses to encrypt for nobody', async () => {
    await expectCode(cryptoApi.encryptText('a', []), 'NO_RECIPIENT');
  });

  it('refuses a text that does not fit, before any RSA work', async () => {
    // Header, one wrapped 2048-bit key with its id and length, nonce, tag.
    const overhead = 2 + (8 + 2 + 256) + 12 + 16;
    const fits = 'a'.repeat(Math.floor((MAX_WIRE_CHARS - PREFIX.length - 1) / 4) * 3 - overhead);
    const wire = await cryptoApi.encryptText(fits, [aliceKey]);
    expect(wire.length).toBeLessThanOrEqual(MAX_WIRE_CHARS);
    expect(wire.length).toBeGreaterThan(MAX_WIRE_CHARS - 4);
    expect(await cryptoApi.decryptWire(wire, [aliceKey])).toBe(fits);

    const encrypt = vi.spyOn(crypto.subtle, 'encrypt');
    const importKey = vi.spyOn(crypto.subtle, 'importKey');
    await expectCode(cryptoApi.encryptText(`${fits}a`, [aliceKey]), 'TOO_LONG');
    await expectCode(cryptoApi.encryptText('ế'.repeat(Math.floor(fits.length / 3) + 1), [aliceKey]), 'TOO_LONG');
    await expectCode(cryptoApi.encryptText(fits, [aliceKey, bobKey]), 'TOO_LONG');
    await expectCode(cryptoApi.encryptText('a'.repeat(5_000_000), [aliceKey]), 'TOO_LONG');
    expect(encrypt).not.toHaveBeenCalled();
    expect(importKey).not.toHaveBeenCalled();
  });

  it('refuses a stored key that is damaged, weak, or not the one its fingerprint names', async () => {
    const weak = publicInfo(orphanPublicKey(1024));
    await expectCode(cryptoApi.encryptText('a', [{ ...bobKey, spki: 'AAAA' }]), 'BAD_PEM');
    await expectCode(cryptoApi.encryptText('a', [{ ...bobKey, spki: eveKey.spki }]), 'BAD_PEM');
    await expectCode(cryptoApi.encryptText('a', [aliceKey, weak]), 'WEAK_KEY');
  });

  it('turns an error of the platform into INTERNAL', async () => {
    vi.spyOn(crypto.subtle, 'encrypt').mockRejectedValue(new Error('details of the input'));
    await expectCode(cryptoApi.encryptText('a', [aliceKey]), 'INTERNAL');
  });
});

describe('decryptWire', () => {
  it('finds the right key among old ones', async () => {
    const wire = await cryptoApi.encryptText('tin cũ', [bobKey]);
    expect(await cryptoApi.decryptWire(wire, [eveKey, aliceKey, bobKey])).toBe('tin cũ');
  });

  it('says NOT_FOR_ME when no key fits', async () => {
    const wire = await cryptoApi.encryptText('bí mật', [aliceKey, bobKey]);
    await expectCode(cryptoApi.decryptWire(wire, [eveKey]), 'NOT_FOR_ME');
    await expectCode(cryptoApi.decryptWire(wire, []), 'NOT_FOR_ME');
  });

  it('ignores whitespace and invisible characters anywhere in the text', async () => {
    const wire = await cryptoApi.encryptText('nguyên vẹn', [aliceKey]);
    const noisy = `\n ${[...wire].join('\u200b')}\u00a0`.replace(/.{90}/g, '$&\r\n\ufeff\u2060\u00ad ');
    expect(await cryptoApi.decryptWire(noisy, [aliceKey])).toBe('nguyên vẹn');
  });

  it('reads what somebody copied out of Teams', async () => {
    const wire = await cryptoApi.encryptText('dán ở trang khác', [aliceKey]);
    const code = wire.split('\n')[1]!;
    const pasted = [
      code,
      code.slice(0, -1),
      `Plain Text\n1\n${code}\nCopy`,
      `An 14:05\n${wire.replace(/.{70}/g, '$&\r\n')}\nBình 14:06\nok`,
      `${wire}\n${await cryptoApi.encryptText('tin sau', [aliceKey])}`,
      `${publicKeyWire(bobKey.spki)}\n${wire}`,
      `LINE1{x}\n${wire}`,
    ];
    for (const text of pasted) expect(await cryptoApi.decryptWire(text, [aliceKey]), text).toBe('dán ở trang khác');
  });

  it('notices a change of any byte', async () => {
    const body = bodyOf(await cryptoApi.encryptText('không được sửa', [aliceKey, bobKey]));
    const idBytes = new Set(Array.from({ length: 8 }, (_, i) => 2 + i));
    for (let i = 0; i < body.length; i++) {
      const changed = Buffer.from(body);
      changed[i]! ^= 1 << (i % 8);
      await expectCode(cryptoApi.decryptWire(wireOf(changed), [aliceKey]), idBytes.has(i) ? 'NOT_FOR_ME' : 'CORRUPT');
    }
  });

  it('notices recipients that were removed, added or put in another order', async () => {
    const body = bodyOf(await cryptoApi.encryptText('a', [aliceKey, bobKey]));
    const [first, second, rest] = [body.subarray(2, 268), body.subarray(268, 534), body.subarray(534)];
    const variants = [
      [Buffer.from([1, 1]), first, rest],
      [Buffer.from([1, 2]), second, first, rest],
      [Buffer.from([1, 3]), first, second, second, rest],
    ];
    for (const parts of variants) {
      await expectCode(cryptoApi.decryptWire(wireOf(Buffer.concat(parts)), [aliceKey]), 'CORRUPT');
    }
  });

  it('refuses a message cut off at any length', async () => {
    const wire = await cryptoApi.encryptText('đầy đủ', [aliceKey, bobKey]);
    for (let length = 0; length < wire.length - 1; length += 3) {
      await expectCode(cryptoApi.decryptWire(wire.slice(0, length), [aliceKey]), 'CORRUPT');
    }
    await expectCode(cryptoApi.decryptWire(wire.slice(0, -2), [aliceKey]), 'CORRUPT');
    const body = bodyOf(wire);
    for (let length = 0; length < body.length; length++) {
      await expectCode(cryptoApi.decryptWire(wireOf(body.subarray(0, length)), [aliceKey]), 'CORRUPT');
    }
    await expectCode(cryptoApi.decryptWire(wireOf(Buffer.concat([body, Buffer.from([0])])), [aliceKey]), 'CORRUPT');
  });

  it('refuses text that is not an encrypted message', async () => {
    const wire = await cryptoApi.encryptText('ab', [aliceKey]);
    const inputs = [
      '',
      'xin chào',
      PREFIX,
      `${PREFIX}!!!!`,
      `${LEGACY_PREFIX}!!!!`,
      `${legacyWireOf(bodyOf(wire))}thêm chữ`,
      wire.replace('}', 'thêm chữ}'),
      wire.replace('E1{', 'E1{E1{'),
      wire.replace('E1', 'E2'),
      wire.replace('E1{', ''),
      publicKeyWire(aliceKey.spki),
      wireOf(Buffer.from([1, 0, ...randomBytes(64)])),
      wireOf(Buffer.from([1, 255, ...randomBytes(64)])),
      wireOf(Buffer.from([2, ...bodyOf(wire).subarray(1)])),
      PREFIX + 'A'.repeat(20_000_000),
      LEGACY_PREFIX + 'A'.repeat(20_000_000),
    ];
    for (const input of inputs) await expectCode(cryptoApi.decryptWire(input, [aliceKey]), 'CORRUPT');
  });

  it('notices unused base64 bits that were changed', async () => {
    const wire = (await Promise.all(['a', 'ab', 'abc'].map((text) => cryptoApi.encryptText(text, [aliceKey])))).find(
      (candidate) => /[^=]=\}$/.test(candidate),
    )!;
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    const changed = `${wire.slice(0, -3)}${alphabet[alphabet.indexOf(wire.at(-3)!) + 1]}=}`;
    expect(bodyOf(changed).equals(bodyOf(wire))).toBe(true);
    await expectCode(cryptoApi.decryptWire(changed, [aliceKey]), 'CORRUPT');
  });

  it('only ever says CORRUPT or NOT_FOR_ME for random bytes', async () => {
    for (let i = 0; i < 300; i++) {
      const body = Buffer.from([1, 1 + (i % 21), ...randomBytes(i * 3)]);
      const code = await cryptoApi.decryptWire(wireOf(body), [aliceKey]).catch((error: { code: string }) => error.code);
      expect(['CORRUPT', 'NOT_FOR_ME']).toContain(code);
    }
  });

  it('refuses what a sender built wrongly', async () => {
    const recipients = [alice.publicKey];
    const inputs = [
      seal(Buffer.from([0x61, 0xff, 0xfe]), { recipients }),
      seal(Buffer.from([0xe1, 0xba]), { recipients }),
      seal('a', { recipients, aadPrefix: '' }),
      seal('a', { recipients, aesKey: randomBytes(48) }),
    ];
    for (const input of inputs) await expectCode(cryptoApi.decryptWire(input, [aliceKey]), 'CORRUPT');
  });

  it('goes on to the next entry when another key has the same id', async () => {
    const id = sha256(spkiDer(alice.publicKey)).subarray(0, 8);
    const extraEntries = [entry(id, wrapFor(bob.publicKey, randomBytes(32)))];
    const wire = seal('vẫn đọc được', { recipients: [alice.publicKey], extraEntries });
    expect(await cryptoApi.decryptWire(wire, [aliceKey])).toBe('vẫn đọc được');
  });

  it('says CORRUPT when the stored private key cannot be loaded, and recovers', async () => {
    const pair = material(rsaPair());
    const wire = await cryptoApi.encryptText('a', [pair]);
    await expectCode(cryptoApi.decryptWire(wire, [{ ...pair, pkcs8: 'AAAA' }]), 'CORRUPT');
    expect(await cryptoApi.decryptWire(wire, [pair])).toBe('a');
  });
});

describe('imported keys', () => {
  it('are imported once and never extractable', async () => {
    const pair = material(rsaPair());
    const importKey = vi.spyOn(crypto.subtle, 'importKey');
    for (const text of ['một', 'hai', 'ba']) {
      expect(await cryptoApi.decryptWire(await cryptoApi.encryptText(text, [pair]), [pair])).toBe(text);
    }
    const calls = importKey.mock.calls as unknown as [string, unknown, unknown, boolean][];
    expect(calls.filter(([format]) => format === 'pkcs8')).toHaveLength(1);
    expect(calls.filter(([format]) => format === 'spki')).toHaveLength(1);
    expect(calls.every((call) => call[3] === false)).toBe(true);
  });

  it('are dropped when too many are held, and loaded again when needed', async () => {
    const first = publicInfo(orphanPublicKey());
    await cryptoApi.encryptText('a', [first]);
    for (let i = 0; i < 64; i++) await cryptoApi.encryptText('a', [publicInfo(orphanPublicKey())]);
    const importKey = vi.spyOn(crypto.subtle, 'importKey');
    await cryptoApi.encryptText('a', [first]);
    expect(importKey.mock.calls.filter((call) => (call[0] as string) === 'spki')).toHaveLength(1);
  });
});
