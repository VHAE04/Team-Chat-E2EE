/**
 * Every message this extension owns starts with this line. A message without it is never touched.
 * It is long and odd so that nobody types it by accident. It must stay free of what Teams turns
 * into something else: spaces, * _ ~ ` for formatting, and emoticons such as :) or <3.
 */
export const MARKER = '<@@#@!#$@|Kq7#Zx9!vR4$Tn2@|#$@!#@@>';

/** The marker of versions 1.0.x: still read, no longer written. */
export const LEGACY_MARKER = '<@@#@!#$@>';

/** Says what a message holds; "1" is the version of the format. */
export const WIRE_ENCRYPTED = 'E1';
export const WIRE_PUBLIC_KEY = 'K1';

/**
 * Longest text handed to Teams in one message. Teams allows about 100 KB per post and recommends to
 * stay within 80 KB (learn.microsoft.com, "Limits and specifications for Microsoft Teams"). It does
 * not say whether a character counts as one or two bytes; at two bytes this is 72 KB.
 */
export const MAX_WIRE_CHARS = 36_000;

/** Upper bound of keys one message is encrypted for, the sender's own key not counted. */
export const MAX_RECIPIENTS = 20;

export const RSA_SIZES = [2048, 3072, 4096] as const;
export type RsaBits = (typeof RSA_SIZES)[number];
export const DEFAULT_RSA_BITS: RsaBits = 3072;
export const MIN_RSA_BITS = 2048;

/** Teams for work and school, and Teams for personal accounts. The manifest names the same two. */
export const TEAMS_ORIGINS: readonly string[] = ['https://teams.cloud.microsoft', 'https://teams.live.com'];

/** Teams' id of the chat with yourself ("Notes to self"); it needs no other person's key. */
export const SELF_CHAT_ID = '48:notes';

/** Teams gives a chat that does not exist yet an id with this prefix and replaces it after the first message. */
export const PREVIEW_CHAT_PREFIX = '19:preview-';
