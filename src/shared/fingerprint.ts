/**
 * Formats a key fingerprint for people to read and compare: the first 128 bits as eight groups,
 * for example "30F2 32A2 0EA2 BF27 1C5D 88E0 41B7 9A63".
 */
export function formatFingerprint(fingerprint: string): string {
  return (fingerprint.slice(0, 32).toUpperCase().match(/.{4}/g) ?? []).join(' ');
}

/** The first two groups, for places with little room. */
export function shortFingerprint(fingerprint: string): string {
  return formatFingerprint(fingerprint).slice(0, 9);
}
