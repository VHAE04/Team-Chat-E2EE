/** Checks for everything that arrives in an RPC. Each returns a clean value or throws an AppError. */
import { PREVIEW_CHAT_PREFIX, RSA_SIZES, type RsaBits } from '../shared/constants';
import { AppError } from '../shared/errors';
import type { ConversationRef } from '../shared/types';
import { isFingerprint, isRecord } from './store';

export const MAX_ID_CHARS = 500;
export const MAX_TITLE_CHARS = 200;
export const MAX_KEY_TEXT_CHARS = 200_000;
export const MAX_MESSAGE_CHARS = 100_000;
export const MAX_WIRE_INPUT_CHARS = 200_000;

export function textParam(value: unknown, maxChars: number): string {
  if (typeof value !== 'string' || value.length > maxChars) throw new AppError('BAD_REQUEST');
  return value;
}

export function keyTextParam(value: unknown): string {
  const text = textParam(value, MAX_KEY_TEXT_CHARS);
  if (text.trim() === '') throw new AppError('BAD_PEM');
  return text;
}

/** An empty field in a form means the same as no field. */
export function optionalKeyTextParam(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  const text = textParam(value, MAX_KEY_TEXT_CHARS);
  return text.trim() === '' ? undefined : text;
}

export function conversationIdParam(value: unknown): string {
  const id = textParam(value, MAX_ID_CHARS);
  // A preview id is replaced after the first message, so anything saved under it would be lost.
  if (id.trim() === '' || id.startsWith(PREVIEW_CHAT_PREFIX)) throw new AppError('BAD_REQUEST');
  return id;
}

export function conversationParam(value: unknown): ConversationRef {
  if (!isRecord(value) || typeof value.title !== 'string') throw new AppError('BAD_REQUEST');
  return {
    id: conversationIdParam(value.id),
    // The cut may split a surrogate pair; the half that is left is dropped.
    title: value.title.trim().slice(0, MAX_TITLE_CHARS).replace(/[\ud800-\udbff]$/, ''),
  };
}

export function booleanParam(value: unknown): boolean {
  if (typeof value !== 'boolean') throw new AppError('BAD_REQUEST');
  return value;
}

export function modeParam(value: unknown): 'add' | 'replace' {
  if (value !== 'add' && value !== 'replace') throw new AppError('BAD_REQUEST');
  return value;
}

export function fingerprintParam(value: unknown): string {
  if (!isFingerprint(value)) throw new AppError('BAD_REQUEST');
  return value;
}

export function bitsParam(value: unknown): RsaBits {
  const bits = RSA_SIZES.find((size) => size === value);
  if (bits === undefined) throw new AppError('BAD_REQUEST');
  return bits;
}
