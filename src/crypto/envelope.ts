import type { Bytes } from '../shared/base64';
import { LEGACY_MARKER, MAX_RECIPIENTS, WIRE_ENCRYPTED } from '../shared/constants';
import { AppError } from '../shared/errors';
import { encryptedWireLength } from '../shared/wire';
import { bytesToHex, concatBytes, hexToBytes } from './bytes';

/**
 * The bytes of an E1 message:
 *
 *   version (1) | N | N x (key id (8) | length (2, big endian) | wrapped AES key) | nonce (12) | ciphertext and tag
 */
const VERSION = 1;
const KEY_ID_BYTES = 8;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
/** Every recipient and the sender. */
export const MAX_ENTRIES = MAX_RECIPIENTS + 1;

export interface WrappedKey {
  /** First 8 bytes of the key's fingerprint, lowercase hex. */
  keyId: string;
  wrapped: Bytes;
}

export interface Envelope {
  entries: WrappedKey[];
  /** Everything before the nonce. */
  header: Bytes;
  nonce: Bytes;
  sealed: Bytes;
}

export function keyIdOf(fingerprint: string): string {
  return fingerprint.slice(0, KEY_ID_BYTES * 2);
}

export function encodeHeader(entries: readonly WrappedKey[]): Bytes {
  const parts = entries.flatMap(({ keyId, wrapped }) => [
    hexToBytes(keyId),
    Uint8Array.of(wrapped.length >> 8, wrapped.length & 0xff),
    wrapped,
  ]);
  return concatBytes(Uint8Array.of(VERSION, entries.length), ...parts);
}

/** Length of the whole message text, from sizes alone. */
export function wireLength(wrappedLengths: readonly number[], plaintextBytes: number): number {
  const header = wrappedLengths.reduce((sum, length) => sum + KEY_ID_BYTES + 2 + length, 2);
  const total = header + NONCE_BYTES + plaintextBytes + TAG_BYTES;
  return encryptedWireLength(4 * Math.ceil(total / 3));
}

/**
 * The GCM additional data: ties the ciphertext to the format and to everything in the header. It
 * has kept the first marker, so that messages of every version open the same way.
 */
export function additionalData(header: Bytes): Bytes {
  return concatBytes(new TextEncoder().encode(LEGACY_MARKER + WIRE_ENCRYPTED), header);
}

export function newNonce(): Bytes {
  return crypto.getRandomValues(new Uint8Array(NONCE_BYTES));
}

/** Throws CORRUPT for bytes that cannot be an envelope. */
export function decodeEnvelope(bytes: Bytes): Envelope {
  const count = bytes[1] ?? 0;
  if (bytes[0] !== VERSION || count < 1 || count > MAX_ENTRIES) throw new AppError('CORRUPT');
  const entries: WrappedKey[] = [];
  let at = 2;
  for (let i = 0; i < count; i++) {
    const start = at + KEY_ID_BYTES + 2;
    if (start > bytes.length) throw new AppError('CORRUPT');
    const end = start + bytes[start - 2]! * 256 + bytes[start - 1]!;
    if (end === start || end > bytes.length) throw new AppError('CORRUPT');
    entries.push({ keyId: bytesToHex(bytes.subarray(at, at + KEY_ID_BYTES)), wrapped: bytes.subarray(start, end) });
    at = end;
  }
  if (bytes.length < at + NONCE_BYTES + TAG_BYTES) throw new AppError('CORRUPT');
  return {
    entries,
    header: bytes.subarray(0, at),
    nonce: bytes.subarray(at, at + NONCE_BYTES),
    sealed: bytes.subarray(at + NONCE_BYTES),
  };
}
