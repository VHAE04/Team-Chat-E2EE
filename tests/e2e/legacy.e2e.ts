/** Messages that versions 1.0.x have left in chats, or still send. */
import { describe, expect, it } from 'vitest';
import { MARKER } from '../../src/shared/constants';
import { describeError } from '../../src/shared/errors';
import { decrypt, encrypt, giveKey, goTo, reads, sendSecure, setUpChat, turnOn } from './support/actions';
import { makeKey } from './support/keys';
import { oldKeyMessage, oldMessage } from './support/legacy';
import { useSession } from './support/session';
import { until } from './support/wait';

const session = useSession();

describe('messages of versions 1.0.x', () => {
  it('are read beside new ones, whoever wrote them, and after the list was rebuilt', async () => {
    const { fake } = session;
    const chat = fake.direct('Alice', 'Bob');
    const [aliceKey, bobKey] = [makeKey(), makeKey()];
    const both = [aliceKey, bobKey];
    const alice = await session.launchUser('Alice');
    await giveKey(alice, aliceKey);
    await setUpChat(alice, { id: chat, title: 'Bob' }, [bobKey]);
    // The new ones first, so that the old ones show nothing that only holds for a fresh page.
    const talk: [string, string][] = [
      [fake.postWire(chat, 'Alice', await encrypt(alice, chat, 'mới, của Alice')), 'mới, của Alice'],
      [fake.post(chat, 'Bob', oldMessage('cũ, của Bob', both), { copilotLayer: false }), 'cũ, của Bob'],
      [fake.post(chat, 'Alice', oldMessage('cũ, của Alice:\n- "một" & <hai>\n- 🎉', both)), 'cũ, của Alice:\n- "một" & <hai>\n- 🎉'],
      [fake.postWire(chat, 'Bob', await encrypt(alice, chat, 'mới, của Bob')), 'mới, của Bob'],
      [fake.post(chat, 'Bob', oldMessage('cũ, sau cùng', both), { copilotLayer: true }), 'cũ, sau cùng'],
    ];
    const plain = fake.post(chat, 'Bob', 'tin thường ở giữa');
    await goTo(alice, chat, 'on');
    for (let round = 0; round < 2; round++) {
      for (const [mid, text] of talk) {
        await reads(alice, mid, text);
        expect((await alice.ui.message(mid, 'message-text').text()).trim()).toBe(text);
        expect(await alice.bubble(mid).innerText(), 'only the decrypted text is shown').toBe('');
      }
      await alice.remount();
    }
    expect(await alice.bubble(plain).innerText()).toBe('tin thường ở giữa');

    // The answer to an old message is a new one.
    await sendSecure(alice, 'trả lời');
    await until('the answer arrives', () => fake.mids(chat).length === talk.length + 2);
    const answer = fake.texts(chat).at(-1) ?? '';
    expect(answer.startsWith(`${MARKER}\nE1{`)).toBe(true);
    await reads(alice, fake.mids(chat).at(-1) ?? '', 'trả lời');
  });

  it('that are damaged or for another key say so', async () => {
    const { fake } = session;
    const chat = fake.direct('Alice', 'Bob');
    const key = makeKey();
    const alice = await session.launchUser('Alice');
    await giveKey(alice, key);
    const good = oldMessage('nguyên vẹn', [key]);
    const at = good.length - 12;
    const changed = good.slice(0, at) + (good[at] === 'A' ? 'B' : 'A') + good.slice(at + 1);
    const bad = [
      [fake.post(chat, 'Bob', good.slice(0, -40)), 'CORRUPT'],
      [fake.post(chat, 'Bob', changed), 'CORRUPT'],
      [fake.post(chat, 'Bob', oldMessage('cho người khác', [makeKey()])), 'NOT_FOR_ME'],
    ] as const;
    const fine = fake.post(chat, 'Bob', good);
    await alice.openChat(chat);
    await reads(alice, fine, 'nguyên vẹn');
    for (const [mid, code] of bad) {
      await alice.frame(mid, 'error');
      await alice.ui.message(mid, 'message-error').waitText(describeError(code));
    }
  });

  it('with a public key are a card, and the key in it can be used', async () => {
    const { fake } = session;
    const chat = fake.direct('Alice', 'Bob');
    const bobKey = makeKey();
    const card = fake.post(chat, 'Bob', oldKeyMessage(bobKey));
    const [alice, bob] = await Promise.all([session.launchUser('Alice'), session.launchUser('Bob')]);
    await Promise.all([giveKey(alice, makeKey()), giveKey(bob, bobKey)]);
    await goTo(alice, chat, 'no-recipient');
    await alice.frame(card, 'key');
    await alice.ui.message(card, 'key-fingerprint').waitText(bobKey.shown);
    await alice.ui.message(card, 'use-key').click();
    await turnOn(alice);
    await sendSecure(alice, 'khoá cũ vẫn dùng được');
    await until('the message arrives', () => fake.mids(chat).length === 2);
    expect(await decrypt(bob, fake.texts(chat)[1] ?? '')).toBe('khoá cũ vẫn dùng được');
  });
});
