/**
 * Messages as versions 1.0.x sent them, made with Node's own crypto after the description of the
 * format and without any code of the extension: they show that what is in old chats stays readable.
 */
import { constants, createCipheriv, createPublicKey, publicEncrypt, randomBytes } from 'node:crypto';
import type { TestKey } from './keys';

/** Written out on purpose: a change of the constant in the source has to break these tests. */
export const OLD_MARKER = '<@@#@!#$@>';

function spkiOf(key: TestKey): Buffer {
  return createPublicKey(key.publicPem).export({ type: 'spki', format: 'der' });
}

/** The whole text of an encrypted message for these keys. */
export function oldMessage(text: string, keys: readonly TestKey[]): string {
  const secret = randomBytes(32);
  const entries = keys.map((key) => {
    const wrapped = publicEncrypt({ key: key.publicPem, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' }, secret);
    const length = Buffer.alloc(2);
    length.writeUInt16BE(wrapped.length);
    return Buffer.concat([Buffer.from(key.fingerprint, 'hex').subarray(0, 8), length, wrapped]);
  });
  const header = Buffer.concat([Buffer.from([1, keys.length]), ...entries]);
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', secret, nonce);
  cipher.setAAD(Buffer.concat([Buffer.from(`${OLD_MARKER}E1`), header]));
  const sealed = Buffer.concat([cipher.update(text, 'utf8'), cipher.final(), cipher.getAuthTag()]);
  return `${OLD_MARKER}E1${Buffer.concat([header, nonce, sealed]).toString('base64')}`;
}

/** The message with which somebody shared their public key. */
export function oldKeyMessage(key: TestKey): string {
  return `${OLD_MARKER}K1${spkiOf(key).toString('base64')}`;
}
