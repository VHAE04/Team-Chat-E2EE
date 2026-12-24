/** Messages as a marker and a code block: what others see of them, and editors that make none. */
import { describe, expect, it } from 'vitest';
import { MARKER } from '../../src/shared/constants';
import { codeOf, decrypt, giveKey, goTo, reads, sendSecure, setUpChat } from './support/actions';
import type { LaunchOptions, TeamsUser } from './support/browser';
import { makeKey } from './support/keys';
import { useSession } from './support/session';
import { until } from './support/wait';

const session = useSession();
const [aliceKey, bobKey] = [makeKey(), makeKey()];

const WIRE = /^E1\{[A-Za-z0-9+/]+={0,2}\}$/;
/** The marker as HTML, in the paragraph of its own that every message begins with. */
const MARKER_LINE = `<p>${MARKER.replaceAll('<', '&lt;').replaceAll('>', '&gt;')}</p>`;

/** Alice in her protected chat with Bob. */
async function start(options?: LaunchOptions) {
  const { fake } = session;
  const chat = fake.direct('Alice', 'Bob');
  const alice = await session.launchUser('Alice', options);
  await giveKey(alice, aliceKey);
  await setUpChat(alice, { id: chat, title: 'Bob' }, [bobKey]);
  await goTo(alice, chat, 'on');
  return { fake, alice, chat, input: alice.ui.bar('secure-input') };
}

async function arrives(chat: string, count: number): Promise<{ mid: string; html: string; text: string }> {
  const { fake } = session;
  await until(`message ${count} arrives`, () => fake.mids(chat).length === count);
  return { mid: fake.mids(chat).at(-1) ?? '', html: fake.messagesPosted().at(-1)?.html ?? '', text: fake.texts(chat).at(-1) ?? '' };
}

/** Nothing of Teams' own is left to see in the bubble. Our own text is not in this: its root is closed. */
async function showsOnlyOurs(user: TeamsUser, mid: string): Promise<void> {
  expect(await user.bubble(mid).innerText()).toBe('');
  // An empty paragraph shows no text either, but it takes room.
  const left = await user.bubble(mid).locator('[data-message-content]').evaluate((content) =>
    [...content.querySelectorAll('*')]
      .filter((part) => !part.matches('tce-message, [data-ask-copilot-content]') && part.getClientRects().length > 0)
      .map((part) => part.outerHTML.slice(0, 200)),
  );
  expect(left).toEqual([]);
}

describe('a message as a code block', () => {
  it('is only its text for those with the extension, and can be copied and opened by those without', async () => {
    const { fake } = session;
    const chat = fake.group('Nhóm', ['Alice', 'Bob', 'Carol']);
    const [alice, bob, carol, bobElsewhere] = await Promise.all([
      session.launchUser('Alice'),
      session.launchUser('Bob', { codePartsApart: true }),
      session.launchUser('Carol', { extension: false }),
      session.launchUser('Bob'),
    ]);
    await Promise.all([giveKey(alice, aliceKey), giveKey(bob, bobKey), giveKey(bobElsewhere, bobKey)]);
    await setUpChat(alice, { id: chat, title: 'Nhóm' }, [bobKey]);
    await Promise.all([goTo(alice, chat, 'on'), goTo(bob, chat, 'no-recipient'), carol.openChat(chat)]);

    const text = 'Mật khẩu wifi:\n"cà phê <sữa> & đá"';
    await sendSecure(alice, text);
    const { mid, html } = await arrives(chat, 1);
    const code = codeOf(html);
    expect(code).toMatch(WIRE);
    expect(html.startsWith(`${MARKER_LINE}<p itemtype="http://schema.skype.com/CodeBlockEditor"`)).toBe(true);
    expect(html.endsWith(`<code>${code}</code></pre>`)).toBe(true);
    for (const user of [alice, bob]) {
      await reads(user, mid, text);
      expect((await user.ui.message(mid, 'message-text').text()).trim()).toBe(text);
      await showsOnlyOurs(user, mid);
    }

    const seen = await carol.bubble(mid).innerText();
    for (const part of [MARKER, 'Plain Text', 'Copy', code]) expect(seen).toContain(part);
    const copied = await carol.copyCode(mid);
    expect(copied).toBe(code);
    expect(await decrypt(bobElsewhere, copied)).toBe(text);
    await expect(decrypt(bobElsewhere, copied.replace('E1{', 'E1{A'))).rejects.toThrow('CORRUPT');

    // The same for a public key: a card for one, text to copy for the other.
    await bob.ui.bar('share-key').click();
    const card = await arrives(chat, 2);
    expect(codeOf(card.html)).toMatch(/^K1\{.+\}$/);
    await alice.frame(card.mid, 'key');
    await alice.ui.message(card.mid, 'key-fingerprint').waitText(bobKey.shown);
    await showsOnlyOurs(alice, card.mid);
    expect(await carol.copyCode(card.mid)).toBe(codeOf(card.html));
  });

  it('is plain text where the editor makes no code block', async () => {
    const { alice, chat } = await start({ codeBlocks: false });
    for (const [index, text] of ['lần đầu', 'lần sau'].entries()) {
      await sendSecure(alice, text);
      const { mid, html } = await arrives(chat, index + 1);
      expect(html).toMatch(/^<p>[^<]+<\/p><p>E1\{[^<]+\}<\/p>$/);
      expect(html.startsWith(MARKER_LINE)).toBe(true);
      await reads(alice, mid, text);
      await showsOnlyOurs(alice, mid);
    }
  });

  it('is plain text while the preference is off, from the next message on', async () => {
    const { alice, chat } = await start();
    for (const [index, codeBlock] of [true, false, true].entries()) {
      await alice.rpc('preferences.set', { codeBlock });
      // Teams hears of the change on its own; the key panel shows nothing of it, so ask what is stored.
      expect((await alice.rpc('state.get', {})).preferences).toEqual({ codeBlock });
      await sendSecure(alice, `tin ${index}`);
      const { mid, html, text } = await arrives(chat, index + 1);
      expect(codeOf(html) !== '', `code block with the preference ${codeBlock}`).toBe(codeBlock);
      expect(html.includes('<pre')).toBe(codeBlock);
      expect(await decrypt(alice, text)).toBe(`tin ${index}`);
      await reads(alice, mid, `tin ${index}`);
      await showsOnlyOurs(alice, mid);
    }
  });
});
