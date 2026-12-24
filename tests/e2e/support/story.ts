/** The whole way of two people from no key to an encrypted talk, for every address of Teams. */
import { expect } from 'vitest';
import { MARKER } from '../../../src/shared/constants';
import { barShows, codeOf, generateInOptions, goTo, reads, sendSecure, turnOn } from './actions';
import type { TeamsUser } from './browser';
import type { Session } from './session';
import { until } from './wait';

/** Clicks the bar's button that shares the public key; it may be in the key panel. */
async function shareKey(user: TeamsUser): Promise<void> {
  const button = user.ui.bar('share-key');
  if (!(await button.visible())) await user.ui.bar('open-keys').click();
  await button.click();
}

/** Alice and Bob make keys, exchange them in `chat`, and talk without the server seeing a word. */
export async function tellStory(session: Session, chat: string, origin?: string): Promise<void> {
  const { fake } = session;
  const options = origin === undefined ? {} : { origin };
  const [alice, bob] = await Promise.all([session.launchUser('Alice', options), session.launchUser('Bob', options)]);
  await Promise.all([goTo(alice, chat, 'no-identity'), goTo(bob, chat, 'no-identity')]);
  const [aliceKey, bobKey] = await Promise.all([generateInOptions(alice), generateInOptions(bob)]);
  await Promise.all([barShows(alice, 'no-recipient'), barShows(bob, 'no-recipient')]);

  await shareKey(alice);
  await until('the key of Alice arrives', () => fake.mids(chat).length === 1);
  await shareKey(bob);
  await until('the key of Bob arrives', () => fake.mids(chat).length === 2);
  const [fromAlice = '', fromBob = ''] = fake.mids(chat);
  await Promise.all([bob.frame(fromAlice, 'key'), alice.frame(fromBob, 'key')]);
  await Promise.all([
    bob.ui.message(fromAlice, 'key-fingerprint').waitVisible(),
    alice.ui.message(fromBob, 'key-fingerprint').waitVisible(),
  ]);
  expect(aliceKey).toContain((await bob.ui.message(fromAlice, 'key-fingerprint').text()).trim());
  expect(bobKey).toContain((await alice.ui.message(fromBob, 'key-fingerprint').text()).trim());

  expect(await bob.ui.message(fromAlice, 'use-key').text()).toBe('Dùng khoá này cho cuộc chat này');
  expect(await alice.ui.message(fromBob, 'use-key').text()).toBe('Dùng khoá này cho cuộc chat này');
  // Seeing a key is not accepting it.
  await Promise.all([barShows(alice, 'no-recipient'), barShows(bob, 'no-recipient')]);
  await Promise.all([bob.ui.message(fromAlice, 'use-key').click(), alice.ui.message(fromBob, 'use-key').click()]);
  await Promise.all([turnOn(alice), turnOn(bob)]);

  const talk: [TeamsUser, string][] = [
    [alice, 'Chào Bob, hẹn gặp lúc mười giờ nhé'],
    [bob, 'Đồng ý! 🎉👩‍👩‍👧 Ở quán cà phê Nắng'],
    [alice, 'Danh sách mật:\n- <b>hoá đơn</b> & hợp đồng\n- chữ ký "nháy"'],
  ];
  for (const [index, [author, text]] of talk.entries()) {
    await sendSecure(author, text);
    await until('the message arrives', () => fake.mids(chat).length === 3 + index);
    const mid = fake.mids(chat).at(-1) ?? '';
    await Promise.all([reads(alice, mid, text), reads(bob, mid, text)]);
    // The whole text and nothing else: line breaks, tags and quotes included.
    expect((await bob.ui.message(mid, 'message-text').text()).trim()).toBe(text);
    expect(await bob.bubble(mid).innerText(), 'nothing of the encrypted text is shown').toBe('');
  }

  expect(fake.messagesPosted()).toHaveLength(5);
  for (const [index, { html }] of fake.messagesPosted().entries()) expect(codeOf(html)).toMatch(index < 2 ? /^K1\{.+\}$/ : /^E1\{.+\}$/);
  const written = fake.posted.filter((entry) => entry.text.trim() !== '');
  expect(written.filter((entry) => !entry.text.startsWith(MARKER))).toEqual([]);
  const seen = [fake.traffic.join('\n'), await alice.pageContent(), await bob.pageContent()];
  for (const secret of ['mười giờ', 'Đồng ý', '🎉', 'quán cà phê', 'Danh sách', 'hoá đơn', 'hợp đồng', 'chữ ký']) {
    for (const place of seen) expect(place.includes(secret), `"${secret}" was found outside our elements`).toBe(false);
  }
  for (const user of [alice, bob]) {
    const keys = (await user.seenByPage()).filter((event) => event.target.startsWith('TCE-'));
    expect(keys, `${user.name}'s page saw typing in our elements`).toEqual([]);
  }
}
