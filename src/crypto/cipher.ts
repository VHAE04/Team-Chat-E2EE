import { base64ToBytes, bytesToBase64, type Bytes } from '../shared/base64';
import { MAX_WIRE_CHARS } from '../shared/constants';
import { AppError } from '../shared/errors';
import type { KeyPairMaterial, PublicKeyInfo } from '../shared/types';
import { encryptedWire, findWire } from '../shared/wire';
import { concatBytes } from './bytes';
import {
  additionalData,
  decodeEnvelope,
  encodeHeader,
  keyIdOf,
  MAX_ENTRIES,
  newNonce,
  wireLength,
  type Envelope,
} from './envelope';
import { loadPrivateKey, openPublicKey, type UsablePublicKey } from './keys';

const OAEP = { name: 'RSA-OAEP' } as const;
const AES_KEY_BYTES = 32;

/** U+2800 is the empty braille pattern: a letter to Unicode, blank on screen. */
const VISIBLE = /[^\s\p{Default_Ignorable_Code_Point}\p{Cc}\u2800]/u;

export async function encryptText(text: string, recipients: readonly PublicKeyInfo[]): Promise<string> {
  if (!VISIBLE.test(text)) throw new AppError('EMPTY');
  if (recipients.length === 0) throw new AppError('NO_RECIPIENT');

  const unique = new Map<string, UsablePublicKey>();
  for (const recipient of recipients) {
    const key = await openPublicKey(recipient);
    unique.set(key.fingerprint, key);
    if (unique.size > MAX_ENTRIES) throw new AppError('TOO_MANY_KEYS');
  }
  const keys = [...unique.values()];

  // UTF-8 never needs fewer bytes than the string has units, so this spares encoding a huge text.
  if (text.length > MAX_WIRE_CHARS) throw new AppError('TOO_LONG');
  const plaintext = new TextEncoder().encode(text);
  const lengths = keys.map((key) => key.wrappedLength);
  if (wireLength(lengths, plaintext.length) > MAX_WIRE_CHARS) throw new AppError('TOO_LONG');

  const rawKey = crypto.getRandomValues(new Uint8Array(AES_KEY_BYTES));
  try {
    const entries = await Promise.all(
      keys.map(async (key) => ({
        keyId: keyIdOf(key.fingerprint),
        wrapped: new Uint8Array(await crypto.subtle.encrypt(OAEP, await key.load(), rawKey)),
      })),
    );
    const header = encodeHeader(entries);
    const nonce = newNonce();
    const aesKey = await crypto.subtle.importKey('raw', rawKey, 'AES-GCM', false, ['encrypt']);
    const algorithm = { name: 'AES-GCM', iv: nonce, additionalData: additionalData(header) };
    const sealed = new Uint8Array(await crypto.subtle.encrypt(algorithm, aesKey, plaintext));
    return encryptedWire(bytesToBase64(concatBytes(header, nonce, sealed)));
  } finally {
    rawKey.fill(0);
  }
}

function readEnvelope(wire: string): Envelope {
  const parsed = findWire(wire, 'encrypted');
  if (!parsed) throw new AppError('CORRUPT');
  const bytes = base64ToBytes(parsed.body);
  // Base64 can carry a few unused bits at its end; comparing notices a change there too.
  if (!bytes || bytesToBase64(bytes) !== parsed.body) throw new AppError('CORRUPT');
  return decodeEnvelope(bytes);
}

/** Null when this wrapped key does not open the message. */
async function openWith(key: KeyPairMaterial, wrapped: Bytes, envelope: Envelope): Promise<Bytes | null> {
  try {
    const rawKey = new Uint8Array(await crypto.subtle.decrypt(OAEP, await loadPrivateKey(key), wrapped));
    if (rawKey.length !== AES_KEY_BYTES) return null;
    const aesKey = await crypto.subtle.importKey('raw', rawKey, 'AES-GCM', false, ['decrypt']);
    rawKey.fill(0);
    const algorithm = { name: 'AES-GCM', iv: envelope.nonce, additionalData: additionalData(envelope.header) };
    return new Uint8Array(await crypto.subtle.decrypt(algorithm, aesKey, envelope.sealed));
  } catch {
    return null;
  }
}

export async function decryptWire(wire: string, keys: readonly KeyPairMaterial[]): Promise<string> {
  const envelope = readEnvelope(wire);
  let addressed = false;
  for (const key of keys) {
    for (const entry of envelope.entries) {
      if (entry.keyId !== keyIdOf(key.fingerprint)) continue;
      addressed = true;
      // A key id is only 8 bytes, so a match may still belong to another key: go on when it fails.
      const plaintext = await openWith(key, entry.wrapped, envelope);
      if (plaintext) return decodeText(plaintext);
    }
  }
  throw new AppError(addressed ? 'CORRUPT' : 'NOT_FOR_ME');
}

function decodeText(bytes: Bytes): string {
  try {
    // Despite its name, ignoreBOM keeps a BOM in the text instead of dropping it.
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw new AppError('CORRUPT');
  }
}
