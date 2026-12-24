import { h, type Child } from '../ui/dom';

/** Stops at quotes, brackets and the invisible characters that can make an address look like another one. */
const URL_PATTERN = /\bhttps?:\/\/[^\s<>"'`\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]+/gi;

/** Splits hostile plain text into text and anchors. Only http and https addresses become anchors. */
export function linkify(text: string): Child[] {
  const parts: Child[] = [];
  let end = 0;
  for (const match of text.matchAll(URL_PATTERN)) {
    const address = trimEnd(match[0]);
    const href = safeHref(address);
    if (!href) continue;
    if (match.index > end) parts.push(text.slice(end, match.index));
    parts.push(h('a', { text: address, attrs: { href, target: '_blank', rel: 'noopener noreferrer' } }));
    end = match.index + address.length;
  }
  if (end < text.length) parts.push(text.slice(end));
  return parts;
}

/** Leaves out the punctuation of the sentence around the address. */
function trimEnd(address: string): string {
  const closing = address.includes('(') ? '.,;:!?' : '.,;:!?)]}';
  let length = address.length;
  while (length > 0 && closing.includes(address.charAt(length - 1))) length--;
  return address.slice(0, length);
}

function safeHref(address: string): string | null {
  if (!URL.canParse(address)) return null;
  const url = new URL(address);
  return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
}
