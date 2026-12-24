import { describe, expect, it } from 'vitest';
import { MARKER, SELF_CHAT_ID } from '../../src/shared/constants';
import { wireLines } from '../../src/shared/wire';
import { storedCodeBlock } from './mock/protocol';
import { barShows, encrypt, giveKey, goTo, reads, setUpChat } from './support/actions';
import type { TeamsUser } from './support/browser';
import { makeKey } from './support/keys';
import { useSession } from './support/session';
import { until } from './support/wait';

const session = useSession();

/** Markup of one row; the extension must not have changed a character of it. */
function rowHtml(user: TeamsUser, mid: string): Promise<string> {
  return user.bubble(mid).evaluate((bubble) => bubble.closest('[data-tid="chat-pane-item"]')?.outerHTML ?? '');
}

describe('messages without the marker', () => {
  it('have the same markup with and without the extension', async () => {
    const { fake } = session;
    const chat = fake.direct('Alice', 'Bob');
    const withExtension = await session.launchUser('Alice');
    await giveKey(withExtension, makeKey());
    await setUpChat(withExtension, { id: SELF_CHAT_ID, title: 'Alice' }, []);
    const wire = await encrypt(withExtension, SELF_CHAT_ID, 'tin mật');

    const plain = [
      fake.post(chat, 'Bob', 'Chào bạn 👋'),
      fake.post(chat, 'Alice', 'hai\ndòng', { copilotLayer: true }),
      fake.postHtml(chat, 'Bob', '<p>chữ <strong>đậm</strong> và <a href="https://example.com/">liên kết</a></p><ul><li>một</li></ul>'),
      fake.post(chat, 'Bob', `dấu ${MARKER}E1 ở giữa câu`),
      fake.post(chat, 'Bob', MARKER.slice(0, -1)),
      // Code blocks that are not ours, one of them with the code of an encrypted message in it.
      fake.postHtml(chat, 'Bob', `<p>chạy lệnh này</p>${storedCodeBlock('npm test &amp;&amp; echo {}', '1')}`),
      fake.postHtml(chat, 'Alice', storedCodeBlock(wireLines(wire).code, '2')),
      fake.post(chat, 'Bob', 'trả lời tin mã hoá', { quote: { author: 'Alice', text: wire } }),
      fake.post(chat, 'Alice', 'trả lời tin mã hoá', { quote: { author: 'Bob', text: wire.slice(0, 80) }, copilotLayer: true }),
    ];
    const encrypted = fake.postWire(chat, 'Bob', wire);
    const without = await session.launchUser('Alice', { extension: false });
    // Tall enough for the virtual list to keep every message mounted.
    const size = { width: 1000, height: 2_400 };
    await Promise.all([withExtension.page.setViewportSize(size), without.page.setViewportSize(size)]);
    await Promise.all([withExtension.openChat(chat), without.openChat(chat)]);
    // Our reader has been through the whole list once this one is open.
    await reads(withExtension, encrypted, 'tin mật');

    for (const mid of plain) expect(await rowHtml(withExtension, mid)).toBe(await rowHtml(without, mid));
    expect(await rowHtml(withExtension, encrypted)).not.toBe(await rowHtml(without, encrypted));
  });

  it('are sent as before while encryption is off, with Enter and with the button', async () => {
    const { fake } = session;
    const chat = fake.direct('Alice', 'Bob');
    const alice = await session.launchUser('Alice');
    await goTo(alice, chat, 'no-identity');
    await alice.typeInTeams('không có khoá\nvẫn gửi được');
    await alice.page.keyboard.press('Enter');
    await until('the first message arrives', () => fake.texts(chat).length === 1);

    await giveKey(alice, makeKey());
    await setUpChat(alice, { id: chat, title: 'Bob' }, [makeKey()], false);
    await barShows(alice, 'off');
    expect(await alice.ui.bar('secure-input').visible()).toBe(false);
    await alice.typeInTeams('có khoá, đang tắt');
    await alice.clickTeamsSend();
    await until('the second message arrives', () => fake.texts(chat).length === 2);
    await alice.typeInTeams('lần nữa');
    await alice.page.keyboard.press('Enter');
    await until('the third message arrives', () => fake.texts(chat).length === 3);
    expect(fake.texts(chat)).toEqual(['không có khoá\nvẫn gửi được', 'có khoá, đang tắt', 'lần nữa']);
    expect(await alice.teamsBox()).toBe('');
  });
});
