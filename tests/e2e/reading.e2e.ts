import { describe, expect, it } from 'vitest';
import { MARKER, SELF_CHAT_ID } from '../../src/shared/constants';
import { describeError } from '../../src/shared/errors';
import { barShows, encrypt, giveKey, goTo, reads, sendSecure, setUpChat, turnOn } from './support/actions';
import type { TeamsUser } from './support/browser';
import { makeKey } from './support/keys';
import { wireHtml } from './support/fake-teams';
import { useSession } from './support/session';
import { until } from './support/wait';

const session = useSession();

/** Alice with a key; what she encrypts for herself can be posted in anybody's name. */
async function reader(): Promise<{ alice: TeamsUser; chat: string; wire: (text: string) => Promise<string> }> {
  const chat = session.fake.direct('Alice', 'Bob');
  const alice = await session.launchUser('Alice');
  await giveKey(alice, makeKey());
  await setUpChat(alice, { id: SELF_CHAT_ID, title: 'Alice' }, []);
  return { alice, chat, wire: (text) => encrypt(alice, SELF_CHAT_ID, text) };
}

/** Changes one character near the end, which belongs to the encrypted text. */
function tampered(wire: string): string {
  const at = wire.length - 12;
  return wire.slice(0, at) + (wire[at] === 'A' ? 'B' : 'A') + wire.slice(at + 1);
}

describe('reading', () => {
  it('shows messages again after Teams removed and rebuilt them, without disturbing React', async () => {
    const { fake } = session;
    const { alice, chat, wire } = await reader();
    const mids: string[] = [];
    for (let i = 0; i < 24; i++) {
      const author = i % 2 ? 'Alice' : 'Bob';
      mids.push(i % 3 === 0 ? fake.postWire(chat, author, await wire(`tin mật ${i}`)) : fake.post(chat, author, `tin thường ${i}`));
    }
    const [first = '', last = ''] = [mids[0], mids[21]];
    await alice.openChat(chat);
    await reads(alice, last, 'tin mật 21');
    for (let round = 0; round < 3; round++) {
      await alice.remount();
      await reads(alice, last, 'tin mật 21');
    }
    const scroll = (top: number) =>
      alice.page.$eval('[data-tid="message-pane-list-viewport"]', (viewport, value) => (viewport.scrollTop = value), top);
    await alice.bubble(first).waitFor({ state: 'detached' });
    await scroll(0);
    await reads(alice, first, 'tin mật 0');
    await alice.bubble(last).waitFor({ state: 'detached' });
    await scroll(100_000);
    await reads(alice, last, 'tin mật 21');
    // Leaving the chat unmounts everything at once.
    await alice.openChat(SELF_CHAT_ID);
    await alice.openChat(chat);
    await reads(alice, last, 'tin mật 21');
  });

  it('follows edits, from one encrypted text to another, to plain text and back', async () => {
    const { fake } = session;
    const { alice, chat, wire } = await reader();
    const mid = fake.postWire(chat, 'Bob', await wire('bản đầu'));
    await alice.openChat(chat);
    await reads(alice, mid, 'bản đầu');
    fake.editHtml(mid, wireHtml(await wire('bản sửa')));
    await reads(alice, mid, 'bản sửa');
    // As plain text, as somebody without code blocks in their editor would send it.
    fake.edit(mid, await wire('bản sửa nữa'));
    await reads(alice, mid, 'bản sửa nữa');
    fake.edit(mid, 'giờ là tin thường');
    await until('the frame is gone', async () => (await alice.bubble(mid).getAttribute('data-tce-frame')) === null);
    const content = alice.page.locator(`#content-${mid}`);
    expect(await content.innerText()).toBe('giờ là tin thường');
    expect(await content.isVisible()).toBe(true);
    expect(await alice.ui.message(mid, 'message-text').visible()).toBe(false);
    fake.editHtml(mid, wireHtml(await wire('lại mã hoá')));
    await reads(alice, mid, 'lại mã hoá');
  });

  it('reads the own text of a reply and leaves the quoted one alone', async () => {
    const { fake } = session;
    const { alice, chat, wire } = await reader();
    const original = await wire('câu gốc');
    const plainReply = fake.post(chat, 'Bob', 'đồng ý', { quote: { author: 'Alice', text: original } });
    const secretReply = fake.postWire(chat, 'Bob', await wire('trả lời mật'), { quote: { author: 'Alice', text: 'hỏi thường' } });
    const both = fake.postWire(chat, 'Bob', await wire('mật cả hai'), { quote: { author: 'Alice', text: original.slice(0, 90) } });
    await alice.openChat(chat);
    await reads(alice, secretReply, 'trả lời mật');
    await reads(alice, both, 'mật cả hai');
    expect(await alice.bubble(plainReply).getAttribute('data-tce-frame')).toBeNull();
    expect(await alice.bubble(plainReply).innerText()).toContain('đồng ý');
    expect(await alice.bubble(secretReply).locator('[data-tid="quoted-reply-card"]').innerText()).toContain('hỏi thường');
  });

  it('marks a changed message, a cut one and one for somebody else as errors', async () => {
    const { fake } = session;
    const chat = fake.direct('Alice', 'Bob');
    const alice = await session.launchUser('Alice');
    // Somebody else's message: made with a key that Alice then throws away.
    const stranger = makeKey();
    await giveKey(alice, stranger);
    await setUpChat(alice, { id: SELF_CHAT_ID, title: 'Alice' }, []);
    const forStranger = await encrypt(alice, SELF_CHAT_ID, 'cho người khác');
    await giveKey(alice, makeKey());
    await alice.rpc('identity.deleteOld', { fingerprint: stranger.fingerprint });

    const good = await encrypt(alice, SELF_CHAT_ID, 'nguyên vẹn');
    const [changed, cut, shortened, other, fine] = [
      tampered(good),
      good.slice(0, -40),
      `${good.slice(0, -41)}}`,
      forStranger,
      good,
    ].map((wire) => fake.postWire(chat, 'Bob', wire)) as [string, string, string, string, string];
    await alice.openChat(chat);
    await reads(alice, fine, 'nguyên vẹn');
    for (const [mid, code] of [[changed, 'CORRUPT'], [cut, 'NO_CODE'], [shortened, 'CORRUPT'], [other, 'NOT_FOR_ME']] as const) {
      await alice.frame(mid, 'error');
      await alice.ui.message(mid, 'message-error').waitText(describeError(code));
      expect(await alice.ui.message(mid, 'message-text').visible()).toBe(false);
    }
    await alice.ui.message(cut, 'show-cipher').click();
    await alice.ui.message(cut, 'cipher-text').waitText(MARKER);
  });

  it('works in the chat with yourself without another key', async () => {
    const { fake } = session;
    const alice = await session.launchUser('Alice');
    await giveKey(alice, makeKey());
    await goTo(alice, SELF_CHAT_ID, 'off');
    await turnOn(alice);
    await sendSecure(alice, 'ghi chú riêng');
    await until('the note arrives', () => fake.texts(SELF_CHAT_ID, 'Alice').length === 1);
    const [mid = ''] = fake.mids(SELF_CHAT_ID, 'Alice');
    await reads(alice, mid, 'ghi chú riêng');
    await alice.ui.bar('toggle').click();
    await barShows(alice, 'off');
    // Reading does not depend on the switch.
    await alice.remount();
    await reads(alice, mid, 'ghi chú riêng');
  });
});
