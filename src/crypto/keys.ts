import { base64ToBytes, bytesToBase64, type Bytes } from '../shared/base64';
import { MAX_RECIPIENTS, MIN_RSA_BITS, RSA_SIZES, type RsaBits } from '../shared/constants';
import { AppError } from '../shared/errors';
import type { KeyPairMaterial, PublicKeyInfo } from '../shared/types';
import { findWires } from '../shared/wire';
import { sha256Hex } from './bytes';
import { encodePkcs8, encodeSpki, readDerKey, type DerKey, type RsaPublicNumbers } from './der';
import {
  decodeKeyBase64,
  decodePemBody,
  findPemBlocks,
  hasEncryptionHeader,
  hasPrivateKeyLine,
  normalizeKeyText,
} from './pem';

const MAX_RSA_BITS = 8192;
const OAEP = { name: 'RSA-OAEP', hash: 'SHA-256' } as const;

const PUBLIC_LABELS: readonly string[] = ['PUBLIC KEY', 'RSA PUBLIC KEY'];
const PRIVATE_LABELS: readonly string[] = ['PRIVATE KEY', 'RSA PRIVATE KEY'];

function checkSize(rsa: RsaPublicNumbers): void {
  if (rsa.bits < MIN_RSA_BITS) throw new AppError('WEAK_KEY');
  if (rsa.bits > MAX_RSA_BITS) throw new AppError('UNSUPPORTED_KEY');
}

/** Runs WebCrypto on bytes that came from outside: its refusal means the key is unusable. */
async function orBadPem<T>(work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch {
    throw new AppError('BAD_PEM');
  }
}

async function describePublicKey(key: CryptoKey, bits: number): Promise<PublicKeyInfo> {
  const spki = new Uint8Array(await crypto.subtle.exportKey('spki', key));
  return { spki: bytesToBase64(spki), fingerprint: await sha256Hex(spki), bits };
}

/** Imports the public half and shows that it encrypts; returns that ciphertext for the private half to open. */
async function provePublicKey(rsa: RsaPublicNumbers, probe: Bytes): Promise<{ info: PublicKeyInfo; sealed: Bytes }> {
  const key = await crypto.subtle.importKey('spki', encodeSpki(rsa), OAEP, true, ['encrypt']);
  const sealed = new Uint8Array(await crypto.subtle.encrypt(OAEP, key, probe));
  return { info: await describePublicKey(key, rsa.bits), sealed };
}

function readPublicDer(der: Bytes): RsaPublicNumbers {
  const key = readDerKey(der);
  if (key.half === 'private') throw new AppError('PRIVATE_KEY_GIVEN');
  if (key.failure) throw new AppError(key.failure);
  return key.rsa;
}

/** The DER of every public key in the text, whatever form the text has. */
function collectPublicDers(text: string): Bytes[] {
  if (hasPrivateKeyLine(text)) throw new AppError('PRIVATE_KEY_GIVEN');
  const wires = findWires(text);
  const shared = wires.filter((wire) => wire.kind === 'public-key');
  const blocks = findPemBlocks(text);
  if (shared.length + blocks.length > 0) {
    // One key that cannot be used fails the whole text: leaving it out silently would leave out a person.
    if (blocks.some((block) => !PUBLIC_LABELS.includes(block.label))) throw new AppError('UNSUPPORTED_KEY');
    return [...shared.map((wire) => decodeKeyBase64(wire.body)), ...blocks.map((block) => decodePemBody(block.body))];
  }
  if (wires.length > 0) throw new AppError('BAD_PEM');
  if (/^\s*(?:ssh-|ecdsa-sha2-)/.test(text)) throw new AppError('UNSUPPORTED_KEY');
  return [decodeKeyBase64(text)];
}

export async function readPublicKeys(text: string): Promise<PublicKeyInfo[]> {
  const found = new Map<string, RsaPublicNumbers>();
  for (const der of collectPublicDers(normalizeKeyText(text))) {
    const rsa = readPublicDer(der);
    found.set(bytesToBase64(encodeSpki(rsa)), rsa);
  }
  if (found.size > MAX_RECIPIENTS) throw new AppError('TOO_MANY_KEYS');
  const numbers = [...found.values()];
  numbers.forEach(checkSize);
  const probe = crypto.getRandomValues(new Uint8Array(32));
  const proved = await orBadPem(Promise.all(numbers.map((rsa) => provePublicKey(rsa, probe))));
  return proved.map(({ info }) => info);
}

/** True when the text holds public keys and nothing worse; used only to choose the better error. */
function isPublicKeyText(text: string): boolean {
  try {
    collectPublicDers(text).forEach(readPublicDer);
    return true;
  } catch {
    return false;
  }
}

function findPrivateKey(text: string): Extract<DerKey, { half: 'private'; failure: null }> {
  const all = findPemBlocks(text);
  const blocks = all.filter((block) => block.label.includes('PRIVATE KEY'));
  if (blocks.length === 0) {
    if (all.some((block) => PUBLIC_LABELS.includes(block.label)) || isPublicKeyText(text)) {
      throw new AppError('PUBLIC_KEY_GIVEN');
    }
    throw new AppError(all.length > 0 ? 'UNSUPPORTED_KEY' : 'BAD_PEM');
  }
  if (blocks.some(({ label, body }) => label === 'ENCRYPTED PRIVATE KEY' || hasEncryptionHeader(body ?? ''))) {
    throw new AppError('ENCRYPTED_PEM');
  }
  if (blocks.some((block) => !PRIVATE_LABELS.includes(block.label))) throw new AppError('UNSUPPORTED_KEY');

  const keys = blocks.map((block) => {
    const key = readDerKey(decodePemBody(block.body));
    if (key.half === 'public') throw new AppError('PUBLIC_KEY_GIVEN');
    if (key.failure) throw new AppError(key.failure);
    return key;
  });
  // Two different private keys in one text: guessing which one is meant could lock the user out.
  if (new Set(keys.map((key) => bytesToBase64(key.pkcs1))).size !== 1) throw new AppError('BAD_PEM');
  return keys[0]!;
}

export async function readKeyPair(privateText: string, publicText?: string): Promise<KeyPairMaterial> {
  const { rsa, pkcs1 } = findPrivateKey(normalizeKeyText(privateText));
  checkSize(rsa);
  const pair = await orBadPem(provePair(rsa, pkcs1));
  if (publicText !== undefined && publicText.trim() !== '') {
    const given = await readPublicKeys(publicText);
    if (given.some((key) => key.fingerprint !== pair.fingerprint)) throw new AppError('KEY_MISMATCH');
  }
  return pair;
}

async function provePair(rsa: RsaPublicNumbers, pkcs1: Bytes): Promise<KeyPairMaterial> {
  const privateKey = await crypto.subtle.importKey('pkcs8', encodePkcs8(pkcs1), OAEP, true, ['decrypt']);
  const probe = crypto.getRandomValues(new Uint8Array(32));
  const { info, sealed } = await provePublicKey(rsa, probe);
  const opened = new Uint8Array(await crypto.subtle.decrypt(OAEP, privateKey, sealed));
  if (bytesToBase64(opened) !== bytesToBase64(probe)) throw new AppError('BAD_PEM');
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey('pkcs8', privateKey));
  return { ...info, pkcs8: bytesToBase64(pkcs8) };
}

export async function generateKeyPair(bits: RsaBits): Promise<KeyPairMaterial> {
  if (!RSA_SIZES.includes(bits)) throw new AppError('BAD_REQUEST');
  const pair = await crypto.subtle.generateKey(
    { ...OAEP, modulusLength: bits, publicExponent: Uint8Array.of(1, 0, 1) },
    true,
    ['encrypt', 'decrypt'],
  );
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey));
  return { ...(await describePublicKey(pair.publicKey, bits)), pkcs8: bytesToBase64(pkcs8) };
}

/** Imported keys by fingerprint, the least recently used one dropped first. */
class KeyCache {
  private readonly keys = new Map<string, Promise<CryptoKey>>();
  constructor(private readonly limit: number) {}

  get(fingerprint: string, load: () => Promise<CryptoKey>): Promise<CryptoKey> {
    const key = this.keys.get(fingerprint) ?? load();
    this.keys.delete(fingerprint);
    this.keys.set(fingerprint, key);
    key.catch(() => {
      if (this.keys.get(fingerprint) === key) this.keys.delete(fingerprint);
    });
    if (this.keys.size > this.limit) this.keys.delete(this.keys.keys().next().value!);
    return key;
  }
}

const publicKeys = new KeyCache(64);
const privateKeys = new KeyCache(16);

export interface UsablePublicKey {
  fingerprint: string;
  /** Length of an RSA-OAEP ciphertext made with this key. */
  wrappedLength: number;
  load(): Promise<CryptoKey>;
}

/** Checks a stored key without doing any RSA work. */
export async function openPublicKey(info: PublicKeyInfo): Promise<UsablePublicKey> {
  const der = base64ToBytes(info.spki);
  if (!der) throw new AppError('BAD_PEM');
  const rsa = readPublicDer(der);
  checkSize(rsa);
  // The fingerprint is what the user compared with the other person, so the key must really have it.
  const fingerprint = await sha256Hex(der);
  if (fingerprint !== info.fingerprint) throw new AppError('BAD_PEM');
  return {
    fingerprint,
    wrappedLength: Math.ceil(rsa.bits / 8),
    load: () => publicKeys.get(fingerprint, () => crypto.subtle.importKey('spki', der, OAEP, false, ['encrypt'])),
  };
}

export function loadPrivateKey(key: KeyPairMaterial): Promise<CryptoKey> {
  return privateKeys.get(key.fingerprint, async () => {
    const der = base64ToBytes(key.pkcs8);
    if (!der) throw new AppError('BAD_PEM');
    return crypto.subtle.importKey('pkcs8', der, OAEP, false, ['decrypt']);
  });
}
