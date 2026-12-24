import { base64ToBytes, type Bytes } from '../shared/base64';
import { AppError } from '../shared/errors';
import { normalizeWireText } from '../shared/wire';

/** Far more than any set of keys needs; keeps a wrongly chosen file from blocking the page. */
const MAX_KEY_TEXT = 1_000_000;

export interface PemBlock {
  label: string;
  /** Text between the BEGIN and END lines; null when they do not belong together or one is missing. */
  body: string | null;
}

const BOUNDARY = /-----(BEGIN|END) ([A-Z0-9 ]{1,60}?) ?-----/g;

/** Undoes what copying from JSON, .env files and editors does to a key file. */
export function normalizeKeyText(text: string): string {
  if (text.length > MAX_KEY_TEXT) throw new AppError('BAD_PEM');
  // The lookbehind lets a row of backslashes be tried once and not from each of them: a chat message
  // with many thousands would stop the service worker for a long time.
  return text
    .replace(/(?<!\\)\\+[nr]/g, '\n')
    .replace(/(?<!\\)\\+t/g, ' ')
    .replace(/(?<!\\)\\+\//g, '/')
    .replace(/[\u200b-\u200f\u2060-\u2064\ufeff]/g, '')
    .replace(/\r/g, '\n')
    .replace(/[^\S\n]+/g, ' ');
}

/**
 * Finds the PEM blocks in normalized text. BEGIN and END lines may be repeated, as they are in the
 * key files this extension was written for.
 */
export function findPemBlocks(text: string): PemBlock[] {
  const blocks: PemBlock[] = [];
  let open: { label: string; start: number } | null = null;
  for (const match of text.matchAll(BOUNDARY)) {
    const label = match[2]!.trim();
    if (match[1] === 'BEGIN') {
      const repeated = !open || text.slice(open.start, match.index).trim() === '';
      if (open && !repeated) blocks.push({ label: open.label, body: null });
      open = { label, start: match.index + match[0].length };
    } else if (open) {
      blocks.push({ label: open.label, body: open.label === label ? text.slice(open.start, match.index) : null });
      open = null;
    }
  }
  if (open) blocks.push({ label: open.label, body: null });
  return blocks;
}

/** True when the text has a BEGIN or END line of a private key, even a damaged one. */
export function hasPrivateKeyLine(text: string): boolean {
  return /\b(?:BEGIN|END) [A-Z0-9 ]{0,40}PRIVATE KEY/.test(text);
}

export function hasEncryptionHeader(body: string): boolean {
  return /Proc-Type: ?4 ?, ?ENCRYPTED/i.test(body);
}

/** The bytes of a block. Throws BAD_PEM. */
export function decodePemBody(body: string | null): Bytes {
  if (body === null) throw new AppError('BAD_PEM');
  return decodeKeyBase64(body.replace(/^ ?[A-Za-z][A-Za-z0-9-]*:.*$/gm, ''));
}

/** Base64 with any line breaks and spaces in it. Throws BAD_PEM. */
export function decodeKeyBase64(text: string): Bytes {
  const bytes = base64ToBytes(normalizeWireText(text));
  if (!bytes || bytes.length === 0) throw new AppError('BAD_PEM');
  return bytes;
}

export function toPem(label: 'PUBLIC KEY' | 'PRIVATE KEY', base64: string): string {
  const lines = base64.match(/.{1,64}/g) ?? [];
  return [`-----BEGIN ${label}-----`, ...lines, `-----END ${label}-----`, ''].join('\n');
}
