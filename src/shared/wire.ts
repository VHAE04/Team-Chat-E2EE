import { LEGACY_MARKER, MARKER, WIRE_ENCRYPTED, WIRE_PUBLIC_KEY } from './constants';

/**
 * The text form of everything this extension sends through Teams, in two lines:
 *
 *   <the marker>
 *   E1{<base64>}   an encrypted message, or
 *   K1{<base64>}   a public key (SubjectPublicKeyInfo)
 *
 * The second line is sent as a code block, because Teams shows a button to copy code: without the
 * extension it can be copied and opened somewhere else. The braces tell where it begins and ends
 * among what Teams puts around code, such as the name of a language or a line number. It is one
 * line, because Teams has been seen to lose the line breaks of copied code.
 *
 * Versions 1.0.x wrote it as one text: <the old marker>E1<base64>
 */
export type WireKind = 'encrypted' | 'public-key';

export interface Wire {
  kind: WireKind;
  body: string;
}

export type ParsedWire =
  | Wire
  /** Starts with a marker but holds nothing this version can read. */
  | { kind: 'unknown' };

const KIND_BY_TAG: Record<string, WireKind> = { [WIRE_ENCRYPTED]: 'encrypted', [WIRE_PUBLIC_KEY]: 'public-key' };
const TAG = `(${WIRE_ENCRYPTED}|${WIRE_PUBLIC_KEY})`;
const ARMORED = new RegExp(`${TAG}\\{([^{}]*)\\}`);
const LEGACY = new RegExp(`^${TAG}([^{}]*)$`);
/** An old message whose marker was not copied along: only a long one is taken for ours. */
const LEGACY_BARE = new RegExp(`^${TAG}([A-Za-z0-9+/]{100,}={0,2})$`);

const INVISIBLE = '\\u00ad\\u200b-\\u200f\\u2060-\\u2064\\ufeff';
/** Spaces and invisible characters an editor or a renderer may add around or inside long text. */
const NOISE = new RegExp(`[\\s${INVISIBLE}]+`, 'g');
const INVISIBLES = new RegExp(`[${INVISIBLE}]+`, 'g');

const spaced = (text: string): string =>
  [...text].map((char) => char.replace(/[$()*+.?[\\\]^{|}]/, '\\$&')).join('\\s*');
const SPACED_TAG = `(${spaced(WIRE_ENCRYPTED)}|${spaced(WIRE_PUBLIC_KEY)})`;
/**
 * Every wire in a text of any origin, with spaces wherever they may be. A new one ends at the next
 * brace, so that one cut off is found too and refused later, not left out. An old one is followed by
 * everything up to the next wire. No part can run over the start of another match, which keeps the
 * search linear on hostile text.
 */
const ANY_WIRE = new RegExp(
  `${SPACED_TAG}\\s*\\{([^{}]*)\\}?|${spaced(LEGACY_MARKER)}\\s*${SPACED_TAG}([^<]*?)(?=<|$|${SPACED_TAG}\\s*\\{)`,
  'g',
);

const BASE64_ONLY = /^[A-Za-z0-9+/]+={0,2}$/;
const MIN_REAL_BODY = 100;

function clean(text: string): string {
  return text.replace(NOISE, '');
}

function toWire(match: RegExpExecArray | null): Wire | null {
  const kind = KIND_BY_TAG[match?.[1] ?? ''];
  return kind ? { kind, body: match?.[2] ?? '' } : null;
}

/** So many characters of a message are enough to see whether it starts with a marker. */
export const LONGEST_MARKER = Math.max(MARKER.length, LEGACY_MARKER.length);

/** True when the first visible characters of `text` are a marker. */
export function startsWithMarker(text: string): boolean {
  // Look at the head only: this runs on every message on screen.
  const head = clean(text.slice(0, 200));
  return head.startsWith(MARKER) || head.startsWith(LEGACY_MARKER);
}

/** True when a marker is anywhere in `text`. */
export function containsMarker(text: string): boolean {
  const cleaned = clean(text);
  return cleaned.includes(MARKER) || cleaned.includes(LEGACY_MARKER);
}

/** Parses the text of a chat message. Null means the message is not ours and must be left alone. */
export function parseWire(text: string): ParsedWire | null {
  const cleaned = clean(text);
  if (cleaned.startsWith(MARKER)) return toWire(ARMORED.exec(cleaned.slice(MARKER.length))) ?? { kind: 'unknown' };
  if (cleaned.startsWith(LEGACY_MARKER)) {
    return toWire(LEGACY.exec(cleaned.slice(LEGACY_MARKER.length))) ?? { kind: 'unknown' };
  }
  return null;
}

/**
 * An old message does not say where it ends, and a name may follow it when several were copied. So
 * whole words of base64 are taken, as many as give a length that base64 can have.
 */
function legacyBody(text: string): string {
  const words: string[] = [];
  let length = 0;
  for (const word of text.trim().split(/\s+/)) {
    if (!BASE64_ONLY.test(word)) break;
    words.push(word);
    length += word.length;
    if (word.endsWith('=')) break;
  }
  while (length % 4 !== 0) length -= words.pop()!.length;
  // Nothing usable: hand on what is there, to be refused as damaged.
  return words.join('') || clean(text);
}

/**
 * Finds what somebody has copied out of Teams and pasted elsewhere: whole messages, with or without
 * the lines around them, or only the text of the code block. Damaged ones are in the list as well.
 */
export function findWires(text: string): Wire[] {
  const wires: Wire[] = [];
  for (const [, tag, body, oldTag, oldText] of text.replace(INVISIBLES, '').matchAll(ANY_WIRE)) {
    const kind = KIND_BY_TAG[clean(tag ?? oldTag ?? '')];
    if (kind) wires.push({ kind, body: tag === undefined ? legacyBody(oldText ?? '') : clean(body ?? '') });
  }
  if (wires.length > 0) return wires;
  const bare = toWire(LEGACY_BARE.exec(clean(text)));
  return bare ? [bare] : [];
}

/** The first wire in `text`, of one kind when given. One that looks whole goes before all others. */
export function findWire(text: string, kind?: WireKind): Wire | null {
  const wires = findWires(text).filter((wire) => kind === undefined || wire.kind === kind);
  const whole = wires.find(({ body }) => body.length >= MIN_REAL_BODY && BASE64_ONLY.test(body));
  return whole ?? wires[0] ?? null;
}

function armored(tag: string, base64: string): string {
  return `${MARKER}\n${tag}{${base64}}`;
}

export function encryptedWire(base64: string): string {
  return armored(WIRE_ENCRYPTED, base64);
}

export function publicKeyWire(base64: string): string {
  return armored(WIRE_PUBLIC_KEY, base64);
}

/** The one spelling of a wire, whatever Teams or an older version made of it. */
export function canonicalWire(wire: Wire): string {
  return wire.kind === 'encrypted' ? encryptedWire(wire.body) : publicKeyWire(wire.body);
}

/** The line that marks a message, and the one that goes into the code block. */
export function wireLines(wire: string): { marker: string; code: string } {
  const end = wire.indexOf('\n');
  return end < 0 ? { marker: wire, code: '' } : { marker: wire.slice(0, end), code: wire.slice(end + 1) };
}

/** Length of the text of an encrypted message with so many characters of base64. */
export function encryptedWireLength(base64Length: number): number {
  return encryptedWire('').length + base64Length;
}

/** Text with the noise removed, to compare what was written in Teams' box with what should be there. */
export function normalizeWireText(text: string): string {
  return clean(text);
}
