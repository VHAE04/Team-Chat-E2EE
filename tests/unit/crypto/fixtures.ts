/** Keys and envelopes made with node:crypto alone, so that nothing here can share a mistake with src/crypto. */
import {
  constants,
  createCipheriv,
  createDecipheriv,
  createHash,
  createPublicKey,
  generateKeyPairSync,
  privateDecrypt,
  publicEncrypt,
  randomBytes,
  type KeyObject,
} from 'node:crypto';
import { expect } from 'vitest';
import type { ErrorCode } from '../../../src/shared/errors';
import { AppError } from '../../../src/shared/errors';
import type { KeyPairMaterial, PublicKeyInfo } from '../../../src/shared/types';

/** What a message of 1.0.x starts with, and what the additional data starts with in every version. */
export const LEGACY_PREFIX = '<@@#@!#$@>E1';
/** What a message of 1.1 starts with; it ends with a brace. */
export const PREFIX = '<@@#@!#$@|Kq7#Zx9!vR4$Tn2@|#$@!#@@>\nE1{';

export interface TestPair {
  publicKey: KeyObject;
  privateKey: KeyObject;
}

export function rsaPair(bits = 2048): TestPair {
  return generateKeyPairSync('rsa', { modulusLength: bits });
}

export const pem = {
  spki: (pair: TestPair): string => pair.publicKey.export({ type: 'spki', format: 'pem' }).toString(),
  pkcs8: (pair: TestPair): string => pair.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
  publicPkcs1: (pair: TestPair): string => pair.publicKey.export({ type: 'pkcs1', format: 'pem' }).toString(),
  privatePkcs1: (pair: TestPair): string => pair.privateKey.export({ type: 'pkcs1', format: 'pem' }).toString(),
};

export function spkiDer(key: KeyObject): Buffer {
  return key.export({ type: 'spki', format: 'der' });
}

export function sha256(bytes: Uint8Array): Buffer {
  return createHash('sha256').update(bytes).digest();
}

export function publicInfo(key: KeyObject): PublicKeyInfo {
  const der = spkiDer(key);
  const bits = key.asymmetricKeyDetails!.modulusLength!;
  return { spki: der.toString('base64'), fingerprint: sha256(der).toString('hex'), bits };
}

export function material(pair: TestPair): KeyPairMaterial {
  const pkcs8 = pair.privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64');
  return { ...publicInfo(pair.publicKey), pkcs8 };
}

/** A well-formed public key that nobody has the private key of. Takes no time to make, whatever its size. */
export function orphanPublicKey(bits = 2048, exponent = 'AQAB'): KeyObject {
  const modulus = randomBytes(bits / 8);
  modulus[0]! |= 0x80;
  modulus[modulus.length - 1]! |= 1;
  return createPublicKey({ key: { kty: 'RSA', n: modulus.toString('base64url'), e: exponent }, format: 'jwk' });
}

/** Writes every BEGIN and END line twice, as in the user's key files. */
export function doubled(text: string): string {
  return text.replace(/^-----.*-----$/gm, '$&\n$&');
}

const OAEP = { padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' } as const;

export interface SealOptions {
  recipients: KeyObject[];
  /** Entries put before the real ones. */
  extraEntries?: Buffer[];
  aesKey?: Buffer;
  aadPrefix?: string;
  /** Writes the text around the base64. Default: as 1.1 does. */
  write?: (body: Uint8Array) => string;
}

export function entry(keyId: Uint8Array, wrapped: Uint8Array): Buffer {
  const length = Buffer.alloc(2);
  length.writeUInt16BE(wrapped.length);
  return Buffer.concat([keyId, length, wrapped]);
}

export function wrapFor(key: KeyObject, aesKey: Uint8Array): Buffer {
  return publicEncrypt({ key, ...OAEP }, aesKey);
}

/** Builds an E1 message from its description. */
export function seal(plaintext: string | Buffer, options: SealOptions): string {
  const aesKey = options.aesKey ?? randomBytes(32);
  const entries = [
    ...(options.extraEntries ?? []),
    ...options.recipients.map((key) => entry(sha256(spkiDer(key)).subarray(0, 8), wrapFor(key, aesKey))),
  ];
  const header = Buffer.concat([Buffer.from([1, entries.length]), ...entries]);
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', aesKey.subarray(0, 32), nonce);
  cipher.setAAD(Buffer.concat([Buffer.from(options.aadPrefix ?? LEGACY_PREFIX, 'utf8'), header]));
  const sealed = Buffer.concat([cipher.update(plaintext), cipher.final(), cipher.getAuthTag()]);
  return (options.write ?? wireOf)(Buffer.concat([header, nonce, sealed]));
}

export function bodyOf(wire: string): Buffer {
  expect(wire.startsWith(PREFIX)).toBe(true);
  expect(wire.endsWith('}')).toBe(true);
  return Buffer.from(wire.slice(PREFIX.length, -1), 'base64');
}

export function wireOf(body: Uint8Array): string {
  return `${PREFIX}${Buffer.from(body).toString('base64')}}`;
}

export function legacyWireOf(body: Uint8Array): string {
  return LEGACY_PREFIX + Buffer.from(body).toString('base64');
}

/** Opens an E1 message with the private key of one recipient. */
export function open(wire: string, pair: TestPair): { text: string; count: number; aesKey: Buffer; nonce: Buffer } {
  const body = bodyOf(wire);
  expect(body[0]).toBe(1);
  const count = body[1]!;
  const mine = sha256(spkiDer(pair.publicKey)).subarray(0, 8);
  let at = 2;
  let aesKey: Buffer | null = null;
  for (let i = 0; i < count; i++) {
    const length = body.readUInt16BE(at + 8);
    if (body.subarray(at, at + 8).equals(mine)) {
      aesKey = privateDecrypt({ key: pair.privateKey, ...OAEP }, body.subarray(at + 10, at + 10 + length));
    }
    at += 10 + length;
  }
  if (!aesKey) throw new Error('no entry for this key');
  const nonce = body.subarray(at, at + 12);
  const decipher = createDecipheriv('aes-256-gcm', aesKey, nonce);
  decipher.setAAD(Buffer.concat([Buffer.from(LEGACY_PREFIX, 'utf8'), body.subarray(0, at)]));
  decipher.setAuthTag(body.subarray(-16));
  const text = Buffer.concat([decipher.update(body.subarray(at + 12, -16)), decipher.final()]).toString('utf8');
  return { text, count, aesKey, nonce };
}

export async function expectCode(work: Promise<unknown>, code: ErrorCode): Promise<void> {
  const error: unknown = await work.then(
    () => 'resolved',
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(AppError);
  expect((error as AppError).code).toBe(code);
}
