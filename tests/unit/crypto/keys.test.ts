import { createPrivateKey, createPublicKey, generateKeyPairSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { cryptoApi } from '../../../src/crypto/index';
import { AppError } from '../../../src/shared/errors';
import { encryptedWire, publicKeyWire } from '../../../src/shared/wire';
import { doubled, expectCode, material, orphanPublicKey, pem, publicInfo, rsaPair, spkiDer } from './fixtures';

const alice = rsaPair();
const bob = rsaPair();
const weak = rsaPair(1024);
const ec = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const ed = generateKeyPairSync('ed25519');
const pss = generateKeyPairSync('rsa-pss', { modulusLength: 2048 });

const aliceInfo = publicInfo(alice.publicKey);
const bobInfo = publicInfo(bob.publicKey);
const spkiPem = (key: { publicKey: typeof ec.publicKey }): string =>
  key.publicKey.export({ type: 'spki', format: 'pem' }).toString();
const pkcs8Pem = (key: { privateKey: typeof ec.privateKey }): string =>
  key.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
const block = (label: string, body: string): string => `-----BEGIN ${label}-----\n${body}\n-----END ${label}-----\n`;
const base64Of = (text: string): string => text.replace(/-----.*-----/g, '').replace(/\s/g, '');

/** Every way a file can be written that must not change what is read. */
const LAYOUTS: Record<string, (text: string) => string> = {
  'as openssl writes it': (text) => text,
  'doubled BEGIN and END lines': doubled,
  'doubled lines and CRLF': (text) => doubled(text).replace(/\n/g, '\r\n'),
  'old Mac line ends': (text) => doubled(text).replace(/\n/g, '\r'),
  'a BOM': (text) => `\ufeff${doubled(text)}`,
  indentation: (text) => doubled(text).replace(/^/gm, '  \t'),
  'spaces at line ends': (text) => doubled(text).replace(/$/gm, '  '),
  'blank lines': (text) => doubled(text).replace(/\n/g, '\n\n'),
  'text around it': (text) => `Khoá của mình đây:\n${doubled(text)}\nXong rồi nhé!`,
  'one line with spaces': (text) => doubled(text).replace(/\n/g, ' '),
  'one line without spaces': (text) => doubled(text).replace(/\n/g, ''),
  'JSON escapes': (text) => JSON.stringify({ key: doubled(text) }),
  'JSON escapes, CRLF and escaped slashes': (text) =>
    JSON.stringify(doubled(text).replace(/\n/g, '\r\n')).replace(/\//g, '\\/'),
  'JSON escaped twice': (text) => JSON.stringify(JSON.stringify(doubled(text))),
  '.env file': (text) => `KEY="${text.replace(/\n/g, '\\n')}"`,
};

describe('readPublicKeys', () => {
  for (const [name, write] of Object.entries(LAYOUTS)) {
    it(`reads SPKI and PKCS#1 with ${name}`, async () => {
      expect(await cryptoApi.readPublicKeys(write(pem.spki(alice)))).toEqual([aliceInfo]);
      expect(await cryptoApi.readPublicKeys(write(pem.publicPkcs1(alice)))).toEqual([aliceInfo]);
    });
  }

  it('reads bare base64, on one or many lines', async () => {
    const base64 = aliceInfo.spki;
    expect(await cryptoApi.readPublicKeys(base64)).toEqual([aliceInfo]);
    expect(await cryptoApi.readPublicKeys(`\n${base64Of(pem.spki(alice)).replace(/.{64}/g, '$&\r\n')}\n`)).toEqual([
      aliceInfo,
    ]);
  });

  it('reads a K1 message, also with characters a renderer added', async () => {
    const wire = publicKeyWire(aliceInfo.spki);
    expect(await cryptoApi.readPublicKeys(wire)).toEqual([aliceInfo]);
    expect(await cryptoApi.readPublicKeys(` ${wire.replace(/.{50}/g, '$&\u200b\n')}`)).toEqual([aliceInfo]);
  });

  it('reads a K1 message copied out of Teams, and one of 1.0.x', async () => {
    const wire = publicKeyWire(aliceInfo.spki);
    const code = wire.split('\n')[1]!;
    const texts = [
      code,
      code.slice(0, -1),
      `Plain Text\n1\n${code}\nCopy`,
      `An 14:05\n${wire}\nBình 14:06\nok`,
      `${encryptedWire('QUJD')}\n${wire}`,
      `<@@#@!#$@>K1${aliceInfo.spki}`,
      `An 14:05\n<@@#@!#$@>K1${aliceInfo.spki.replace(/.{76}/g, '$&\n')}\nBình 14:06`,
      `K1${aliceInfo.spki}`,
    ];
    for (const text of texts) expect(await cryptoApi.readPublicKeys(text), text).toEqual([aliceInfo]);
  });

  it('reads every key when several K1 messages or PEM files are pasted together', async () => {
    const [first, second] = [publicKeyWire(aliceInfo.spki), publicKeyWire(bobInfo.spki)];
    const old = `<@@#@!#$@>K1${bobInfo.spki}`;
    for (const text of [`${first}\n${second}`, `An 14:05\n${first}\nBình 14:06\n${old}`, `${first}\n${pem.spki(bob)}`]) {
      expect(await cryptoApi.readPublicKeys(text), text).toEqual([aliceInfo, bobInfo]);
    }
  });

  it('refuses all of them when one is damaged, so that nobody is left out silently', async () => {
    const good = publicKeyWire(aliceInfo.spki);
    const cut = publicKeyWire(bobInfo.spki.slice(0, 200));
    const old = `<@@#@!#$@>K1${bobInfo.spki}`;
    const texts = [
      `${good}\n${cut}`,
      `${cut}\n${good}`,
      `${cut.slice(0, -1)}\n${good}`,
      `${good}\n${old.slice(0, 300)}`,
      `${old}!\n${good}`,
      `${good}\n${block('PUBLIC KEY', 'AAAA')}`,
    ];
    for (const text of texts) await expectCode(cryptoApi.readPublicKeys(text), 'BAD_PEM');
  });

  it('is not held up by hostile text, which can come from a chat message', async () => {
    for (const unit of ['\\', '\\\\x', '-', '-----BEGIN ', '-----BEGIN PUBLIC KEY-----', 'BEGIN ', 'K1{', 'K1{}', ' ', '\n', 'A:']) {
      const text = unit.repeat(Math.ceil(200_000 / unit.length));
      for (const input of [text, publicKeyWire(text), block('PUBLIC KEY', text)]) {
        const begin = performance.now();
        await expect(cryptoApi.readPublicKeys(input)).rejects.toBeInstanceOf(AppError);
        expect(performance.now() - begin, JSON.stringify(unit)).toBeLessThan(1000);
      }
    }
  });

  it('reads several keys in order and counts a repeated one once', async () => {
    const text = doubled(pem.spki(alice)) + 'của Bob:\n' + doubled(pem.publicPkcs1(bob)) + pem.publicPkcs1(alice);
    expect(await cryptoApi.readPublicKeys(text)).toEqual([aliceInfo, bobInfo]);
  });

  it('gives one fingerprint for a key whose DER leaves out the NULL parameters', async () => {
    const der = spkiDer(alice.publicKey);
    const without = Buffer.concat([der.subarray(0, 4), Buffer.from([0x30, 0x0b]), der.subarray(6, 17), der.subarray(19)]);
    without.writeUInt16BE(der.readUInt16BE(2) - 2, 2);
    expect(await cryptoApi.readPublicKeys(without.toString('base64'))).toEqual([aliceInfo]);
  });

  it('refuses a private key in every form', async () => {
    const encrypted = alice.privateKey.export({ type: 'pkcs8', format: 'pem', cipher: 'aes-256-cbc', passphrase: 'x' });
    const inputs = [
      pem.pkcs8(alice),
      doubled(pem.privatePkcs1(alice)),
      encrypted.toString(),
      pkcs8Pem(ec),
      block('OPENSSH PRIVATE KEY', 'b3BlbnNzaA=='),
      pem.spki(alice) + pem.pkcs8(alice),
      `-----BEGIN PRIVATE KEY-----\n${aliceInfo.spki.slice(0, 100)}`,
      base64Of(pem.pkcs8(alice)),
      base64Of(pem.privatePkcs1(alice)),
      block('PUBLIC KEY', base64Of(pem.pkcs8(alice))),
      publicKeyWire(base64Of(pem.pkcs8(alice))),
      base64Of(pkcs8Pem(ec)),
    ];
    for (const input of inputs) await expectCode(cryptoApi.readPublicKeys(input), 'PRIVATE_KEY_GIVEN');
  });

  it('refuses keys that are not plain RSA', async () => {
    const inputs = [
      spkiPem(ec),
      spkiPem(ed),
      spkiPem(pss),
      base64Of(spkiPem(ec)),
      block('CERTIFICATE', 'MIIB'),
      pem.spki(alice) + block('CERTIFICATE', 'MIIB'),
      pem.spki(alice) + spkiPem(ec),
      'ssh-rsa AAAAB3NzaC1yc2E= me@host',
    ];
    for (const input of inputs) await expectCode(cryptoApi.readPublicKeys(input), 'UNSUPPORTED_KEY');
  });

  it('checks the key size', async () => {
    await expectCode(cryptoApi.readPublicKeys(pem.spki(weak)), 'WEAK_KEY');
    await expectCode(cryptoApi.readPublicKeys(publicInfo(orphanPublicKey(2040)).spki), 'WEAK_KEY');
    await expectCode(cryptoApi.readPublicKeys(publicInfo(orphanPublicKey(8200)).spki), 'UNSUPPORTED_KEY');
    expect((await cryptoApi.readPublicKeys(publicInfo(orphanPublicKey(4096)).spki))[0]?.bits).toBe(4096);
  });

  it('refuses an exponent of 1, which would not encrypt at all', async () => {
    await expectCode(cryptoApi.readPublicKeys(publicInfo(orphanPublicKey(2048, 'AQ')).spki), 'BAD_PEM');
  });

  it('refuses more keys than a chat can have', async () => {
    const keys = Array.from({ length: 21 }, () => pem.spki({ ...alice, publicKey: orphanPublicKey() }));
    expect(await cryptoApi.readPublicKeys(keys.slice(1).join(''))).toHaveLength(20);
    await expectCode(cryptoApi.readPublicKeys(keys.join('')), 'TOO_MANY_KEYS');
  });

  it('refuses everything unreadable', async () => {
    const good = pem.spki(alice);
    const inputs = [
      '',
      '   \n',
      'xin chào',
      'AAAA',
      '<@@#@!#$@>',
      `<@@#@!#$@>E1${aliceInfo.spki}`,
      encryptedWire(aliceInfo.spki),
      publicKeyWire(''),
      publicKeyWire('!!!'),
      '<@@#@!#$@>K1',
      '<@@#@!#$@>K1!!!',
      block('PUBLIC KEY', ''),
      block('PUBLIC KEY', '@@@@'),
      good.replace(/-----END.*/, ''),
      good.replace(/-----BEGIN.*/, ''),
      good.replace('END PUBLIC', 'END RSA PUBLIC'),
      good + good.replace(/-----END.*/, ''),
      Buffer.concat([spkiDer(alice.publicKey), Buffer.from([0])]).toString('base64'),
      'A'.repeat(2_000_000),
    ];
    for (const input of inputs) await expectCode(cryptoApi.readPublicKeys(input), 'BAD_PEM');
  });

  it('refuses a key cut off at any length', async () => {
    const der = spkiDer(alice.publicKey);
    for (let length = 1; length < der.length; length += 5) {
      await expectCode(cryptoApi.readPublicKeys(der.subarray(0, length).toString('base64')), 'BAD_PEM');
    }
  });
});

describe('readKeyPair', () => {
  const expected = material(alice);

  for (const [name, write] of Object.entries(LAYOUTS)) {
    it(`reads PKCS#8 and PKCS#1 with ${name}`, async () => {
      expect(await cryptoApi.readKeyPair(write(pem.pkcs8(alice)))).toEqual(expected);
      expect(await cryptoApi.readKeyPair(write(pem.privatePkcs1(alice)))).toEqual(expected);
    });
  }

  it('accepts the public key that belongs to it, in any form', async () => {
    for (const text of [doubled(pem.spki(alice)), pem.publicPkcs1(alice), publicKeyWire(aliceInfo.spki), '', ' \n']) {
      expect(await cryptoApi.readKeyPair(doubled(pem.pkcs8(alice)), text)).toEqual(expected);
    }
  });

  it('accepts a file that holds both halves', async () => {
    expect(await cryptoApi.readKeyPair(pem.spki(alice) + pem.pkcs8(alice))).toEqual(expected);
  });

  it('checks the public key it is given', async () => {
    const own = pem.pkcs8(alice);
    await expectCode(cryptoApi.readKeyPair(own, pem.spki(bob)), 'KEY_MISMATCH');
    await expectCode(cryptoApi.readKeyPair(own, pem.spki(alice) + pem.spki(bob)), 'KEY_MISMATCH');
    await expectCode(cryptoApi.readKeyPair(own, own), 'PRIVATE_KEY_GIVEN');
    await expectCode(cryptoApi.readKeyPair(own, 'xin chào'), 'BAD_PEM');
  });

  it('says so when only a public key was given', async () => {
    const inputs = [
      pem.spki(alice),
      doubled(pem.publicPkcs1(alice)),
      aliceInfo.spki,
      publicKeyWire(aliceInfo.spki),
      block('PRIVATE KEY', aliceInfo.spki),
    ];
    for (const input of inputs) await expectCode(cryptoApi.readKeyPair(input), 'PUBLIC_KEY_GIVEN');
  });

  it('says so when the key has a password', async () => {
    const options = { format: 'pem', cipher: 'aes-256-cbc', passphrase: 'x' } as const;
    const pkcs8 = alice.privateKey.export({ type: 'pkcs8', ...options }).toString();
    const pkcs1 = alice.privateKey.export({ type: 'pkcs1', ...options }).toString();
    expect(pkcs1).toContain('Proc-Type: 4,ENCRYPTED');
    const mislabelled = block('PRIVATE KEY', base64Of(pkcs8));
    for (const input of [pkcs8, doubled(pkcs8), pkcs1, doubled(pkcs1), mislabelled]) {
      await expectCode(cryptoApi.readKeyPair(input), 'ENCRYPTED_PEM');
    }
  });

  it('refuses keys that are not plain RSA', async () => {
    const inputs = [
      pkcs8Pem(ec),
      ec.privateKey.export({ type: 'sec1', format: 'pem' }).toString(),
      pkcs8Pem(ed),
      pkcs8Pem(pss),
      block('OPENSSH PRIVATE KEY', 'b3BlbnNzaA=='),
      block('CERTIFICATE', 'MIIB'),
    ];
    for (const input of inputs) await expectCode(cryptoApi.readKeyPair(input), 'UNSUPPORTED_KEY');
  });

  it('refuses a short key', async () => {
    await expectCode(cryptoApi.readKeyPair(pem.pkcs8(weak)), 'WEAK_KEY');
  });

  it('refuses unreadable text and two different private keys', async () => {
    const good = pem.pkcs8(alice);
    const inputs = ['', 'xin chào', good.replace(/-----END.*/, ''), good.slice(0, 900), good + pem.pkcs8(bob)];
    for (const input of inputs) await expectCode(cryptoApi.readKeyPair(input), 'BAD_PEM');
    expect(await cryptoApi.readKeyPair(good + pem.privatePkcs1(alice))).toEqual(expected);
  });

  it('refuses a private key whose numbers do not work together', async () => {
    const jwk = alice.privateKey.export({ format: 'jwk' });
    const foreign = Buffer.from(bob.publicKey.export({ format: 'jwk' }).n as string, 'base64url');
    const der = alice.privateKey.export({ type: 'pkcs8', format: 'der' });
    const modulus = Buffer.from(jwk.n as string, 'base64url');
    const at = der.indexOf(modulus);
    expect(at).toBeGreaterThan(0);
    foreign.copy(der, at);
    await expectCode(cryptoApi.readKeyPair(block('PRIVATE KEY', der.toString('base64'))), 'BAD_PEM');
  });
});

describe('generateKeyPair and PEM output', () => {
  it('makes a pair that node reads and that comes back unchanged from its files', async () => {
    const pair = await cryptoApi.generateKeyPair(2048);
    const publicPem = cryptoApi.publicKeyToPem(pair);
    const privatePem = cryptoApi.privateKeyToPem(pair);
    expect(publicPem).toBe(createPublicKey(publicPem).export({ type: 'spki', format: 'pem' }));
    expect(privatePem).toBe(createPrivateKey(privatePem).export({ type: 'pkcs8', format: 'pem' }));
    expect(publicInfo(createPublicKey(privatePem))).toEqual({
      spki: pair.spki,
      fingerprint: pair.fingerprint,
      bits: 2048,
    });
    expect(await cryptoApi.readKeyPair(doubled(privatePem), doubled(publicPem))).toEqual(pair);
  });

  it('refuses a size that is not offered', async () => {
    await expectCode(cryptoApi.generateKeyPair(1024 as 2048), 'BAD_REQUEST');
  });
});
