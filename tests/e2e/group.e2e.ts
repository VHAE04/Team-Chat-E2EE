import { describe, expect, it } from 'vitest';
import { MARKER } from '../../src/shared/constants';
import { describeError } from '../../src/shared/errors';
import { formatFingerprint } from '../../src/shared/fingerprint';
import { barShows, giveKey, goTo, reads, sendSecure, setUpChat, turnOn } from './support/actions';
import type { TeamsUser } from './support/browser';
import { makeKey } from './support/keys';
import { useSession } from './support/session';
import { until } from './support/wait';

const session = useSession();

const launchThree = () => Promise.all((['Alice', 'Bob', 'Carol'] as const).map((name) => session.launchUser(name)));

/** Runs `action` and returns the id of the message that it makes appear in the group. */
async function newMessage(group: string, action: () => Promise<void>): Promise<string> {
  const before = session.fake.mids(group).length;
  await action();
  await until('the message arrives', () => session.fake.mids(group).length > before);
  return session.fake.mids(group)[before] ?? '';
}

const say = (user: TeamsUser, group: string, text: string) => newMessage(group, () => sendSecure(user, text));

async function cannotRead(user: TeamsUser, mid: string, text: string): Promise<void> {
  await user.frame(mid, 'error');
  await user.ui.message(mid, 'message-error').waitText(describeError('NOT_FOR_ME'));
  expect(await user.ui.message(mid, 'message-text').exists()).toBe(false);
  expect(await user.ui.dump()).not.toContain(text);
}

async function savedKeys(user: TeamsUser, group: string): Promise<string[]> {
  const chat = (await user.rpc('state.get', {})).conversations.find(({ id }) => id === group);
  return (chat?.recipients ?? []).map((key) => key.fingerprint);
}

describe('a group of three', () => {
  it('exchanges keys through cards, and all three read each other', async () => {
    const { fake } = session;
    const group = fake.group('Nhóm A', ['Alice', 'Bob', 'Carol']);
    const users = await launchThree();
    const keys = users.map(() => makeKey());
    await Promise.all(users.map((user, i) => giveKey(user, keys[i]!)));
    await Promise.all(users.map((user) => goTo(user, group, 'no-recipient')));

    const cards: string[] = [];
    for (const user of users) cards.push(await newMessage(group, () => user.ui.bar('share-key').click()));
    // Each accepts the keys of the two others; the second is added to the first and replaces nothing.
    await Promise.all(
      users.map(async (user, mine) => {
        for (const [index, mid] of cards.entries()) {
          await user.frame(mid, 'key');
          if (index === mine) {
            await user.ui.message(mid, 'key-status').waitText('Đây là public key của bạn.');
            continue;
          }
          await user.ui.message(mid, 'key-fingerprint').waitText(keys[index]!.shown);
          const use = user.ui.message(mid, 'use-key');
          expect(await use.text()).toBe('Thêm khoá này');
          await use.click();
          await user.ui.message(mid, 'key-status').waitText('Đã lưu khoá.');
        }
      }),
    );
    for (const [mine, user] of users.entries()) {
      const others = keys.filter((_, index) => index !== mine).map((key) => key.fingerprint);
      expect(await savedKeys(user, group)).toEqual(others);
    }

    await Promise.all(users.map(turnOn));
    await users[0]!.ui.bar('status').waitText('2 khoá');
    for (const user of users) {
      const text = `${user.name} chào cả nhóm 🎉`;
      const mid = await say(user, group, text);
      await Promise.all(users.map((reader) => reads(reader, mid, text)));
    }
    for (const { text } of fake.messagesPosted()) expect(text.startsWith(MARKER)).toBe(true);
    expect(fake.traffic.join('\n')).not.toContain('chào cả nhóm');
  });

  it('shuts out a member without a saved key, and one whose key was removed, until none is left', async () => {
    const { fake } = session;
    const group = fake.group('Nhóm A', ['Alice', 'Bob', 'Carol']);
    const [alice, bob, carol] = (await launchThree()) as [TeamsUser, TeamsUser, TeamsUser];
    const [aliceKey, bobKey, carolKey] = [makeKey(), makeKey(), makeKey()];
    await Promise.all([giveKey(alice, aliceKey), giveKey(bob, bobKey), giveKey(carol, carolKey)]);
    await setUpChat(alice, { id: group, title: 'Nhóm A' }, [bobKey]);
    await Promise.all([goTo(alice, group, 'on'), goTo(bob, group, 'no-recipient'), goTo(carol, group, 'no-recipient')]);

    const first = await say(alice, group, 'chỉ Bob đọc được');
    await Promise.all([reads(alice, first, 'chỉ Bob đọc được'), reads(bob, first, 'chỉ Bob đọc được')]);
    await cannotRead(carol, first, 'chỉ Bob đọc được');

    // Carol does what the message tells her, and can read from then on.
    const card = await newMessage(group, () => carol.ui.bar('share-key').click());
    await alice.ui.message(card, 'use-key').click();
    await alice.ui.bar('status').waitText('2 khoá');
    const second = await say(alice, group, 'giờ cả ba cùng đọc');
    await Promise.all([alice, bob, carol].map((user) => reads(user, second, 'giờ cả ba cùng đọc')));
    await cannotRead(carol, first, 'chỉ Bob đọc được');

    // Bob's key is the first in the list.
    await alice.ui.bar('open-keys').click();
    await alice.ui.bar('key-list').waitText(formatFingerprint(carolKey.fingerprint));
    expect(await savedKeys(alice, group)).toEqual([bobKey.fingerprint, carolKey.fingerprint]);
    await alice.ui.bar('remove-key').click();
    await alice.ui.bar('status').waitText('1 khoá');
    expect(await savedKeys(alice, group)).toEqual([carolKey.fingerprint]);
    const third = await say(alice, group, 'Bob không còn trong danh sách');
    await Promise.all([alice, carol].map((user) => reads(user, third, 'Bob không còn trong danh sách')));
    await cannotRead(bob, third, 'Bob không còn trong danh sách');
    // What he could read before stays readable.
    await reads(bob, second, 'giờ cả ba cùng đọc');

    await alice.ui.bar('key-list').waitText(formatFingerprint(carolKey.fingerprint));
    await alice.ui.bar('remove-key').click();
    await barShows(alice, 'no-recipient');
    await alice.ui.get('tce-toast', 'toast-text').waitText('mã hoá đã tắt');
    await alice.ui.bar('secure-input').waitHidden();
    const chat = (await alice.rpc('state.get', {})).conversations.find(({ id }) => id === group);
    expect(chat).toMatchObject({ enabled: false, recipients: [] });
    // Teams' own box is back, and what is sent with it is an ordinary message.
    const plain = await newMessage(group, async () => {
      await alice.typeInTeams('tin thường');
      await alice.clickTeamsSend();
    });
    expect(fake.texts(group).at(-1)).toBe('tin thường');
    await bob.bubble(plain).getByText('tin thường').waitFor();
    expect(await bob.bubble(plain).getAttribute('data-tce-frame')).toBeNull();
  });
});
