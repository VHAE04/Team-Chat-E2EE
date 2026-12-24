// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { cryptoApi } from '../../../src/crypto';
import { describeError } from '../../../src/shared/errors';
import { formatFingerprint } from '../../../src/shared/fingerprint';
import { canonicalWire, findWire } from '../../../src/shared/wire';
import { LEGACY_KEY, LEGACY_KEY_MESSAGE, LEGACY_MESSAGE, LEGACY_TEXT } from './legacy';
import { codeMessage, html, message, ref, setup, settle, stillVisible, textOf } from './support';

/** The background's part of the work, done by its own code. */
const real = {
  'message.decrypt': async ({ wire }: { wire: string }) => ({ text: await cryptoApi.decryptWire(wire, [LEGACY_KEY]) }),
  'publicKey.inspect': async ({ text }: { text: string }) => ({
    keys: (await cryptoApi.readPublicKeys(text)).map((key) => ({ ...key, mine: false })),
  }),
  'conversation.saveKeys': () => ({}),
};

const respell = (text: string): string => canonicalWire(findWire(text) as Parameters<typeof canonicalWire>[0]);

const half = Math.floor(LEGACY_MESSAGE.length / 2);
const SHAPES: [string, string][] = [
  ['in a paragraph', `<p>${html(LEGACY_MESSAGE)}</p>`],
  ['in two paragraphs with spaces', `<p>${html(LEGACY_MESSAGE.slice(0, half))}\u200b</p>\n<p>${LEGACY_MESSAGE.slice(half)}&nbsp;</p>`],
  ['as bare text', html(LEGACY_MESSAGE)],
  ['in an extra wrapper with a button', `<div data-ask-copilot-content=""><p>${html(LEGACY_MESSAGE)}</p><button>See more</button></div>`],
];

describe('messages written by version 1.0.1', () => {
  it.each(SHAPES)('are decrypted %s', async (_name, inner) => {
    const { reader } = setup(real);
    const { content, bubble } = message(inner);
    reader.scan(document);
    await vi.waitFor(() => expect(textOf(content, 'message-text')).toBe(LEGACY_TEXT));
    expect(bubble.getAttribute('data-tce-frame')).toBe('ok');
    expect(stillVisible(content)).toEqual([]);
  });

  it('share the answer with the same message in the new form', async () => {
    const { reader, call } = setup(real);
    const shown = [`<p>${html(LEGACY_MESSAGE)}</p>`, codeMessage(respell(LEGACY_MESSAGE))].map((inner) => message(inner).content);
    reader.scan(document);
    await vi.waitFor(() => expect(shown.map((content) => textOf(content, 'message-text'))).toEqual([LEGACY_TEXT, LEGACY_TEXT]));
    expect(call).toHaveBeenCalledTimes(1);
  });

  it('are damaged, not without code, when their end is missing', async () => {
    const { reader } = setup(real);
    const { content } = message(`<p>${html(LEGACY_MESSAGE.slice(0, -8))}</p>`);
    reader.scan(document);
    await vi.waitFor(() => expect(textOf(content, 'message-error')).toBe(describeError('CORRUPT')));
  });

  it.each([
    ['as it was', `<p>${html(LEGACY_KEY_MESSAGE)}</p>`],
    ['in the new form', codeMessage(respell(LEGACY_KEY_MESSAGE))],
  ])('offer their public key, %s, and it can be saved', async (_name, inner) => {
    const { reader, call } = setup(real);
    const { content } = message(inner);
    reader.scan(document);
    await vi.waitFor(() => expect(textOf(content, 'key-fingerprint')).toBe(formatFingerprint(LEGACY_KEY.fingerprint)));
    ref(content, 'use-key')!.click();
    await settle();
    const [, params] = call.mock.calls.find(([method]) => method === 'conversation.saveKeys')!;
    const saved = await cryptoApi.readPublicKeys((params as { text: string }).text);
    expect(saved.map((key) => key.fingerprint)).toEqual([LEGACY_KEY.fingerprint]);
  });
});
