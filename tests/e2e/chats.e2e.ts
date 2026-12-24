import { describe, expect, it } from 'vitest';
import { MARKER } from '../../src/shared/constants';
import { barShows, decrypt, giveKey, goTo, ref, sendSecure, setUpChat, turnOn } from './support/actions';
import { makeKey } from './support/keys';
import { useSession } from './support/session';
import { until } from './support/wait';

const session = useSession();

describe('changing chats', () => {
  it('shows the right state for each chat and keeps each draft with its chat', async () => {
    const { fake } = session;
    const [bob, carol] = [fake.direct('Alice', 'Bob'), fake.direct('Alice', 'Carol')];
    const preview = fake.preview('Alice', 'Dũng');
    const alice = await session.launchUser('Alice');
    await giveKey(alice, makeKey());
    await setUpChat(alice, { id: bob, title: 'Bob' }, [makeKey()]);

    await goTo(alice, bob, 'on');
    const input = alice.ui.bar('secure-input');
    await input.type('nháp mật cho Bob');
    await input.waitValue('nháp mật cho Bob');

    await goTo(alice, carol, 'no-recipient');
    await input.waitHidden();
    await alice.typeInTeams('nháp thường cho Carol');
    await goTo(alice, preview, 'preview');
    await goTo(alice, fake.notes('Alice'), 'off');
    await goTo(alice, bob, 'on');
    await input.waitValue('nháp mật cho Bob');
    await goTo(alice, carol, 'no-recipient');
    expect(await alice.teamsBox()).toBe('<p>nháp thường cho Carol</p>');
    await alice.clickTeamsSend();
    await until('the plain message arrives', () => fake.texts(carol).length === 1);

    await goTo(alice, bob, 'on');
    await input.focus();
    await alice.page.keyboard.press('Enter');
    await until('the encrypted message arrives', () => fake.texts(bob).length === 1);
    expect(await decrypt(alice, fake.texts(bob)[0] ?? '')).toBe('nháp mật cho Bob');
    expect(fake.texts(carol)).toEqual(['nháp thường cho Carol']);
    expect(fake.messagesPosted()).toHaveLength(2);
    expect(fake.traffic.join('\n')).not.toContain('nháp mật');
  });

  it('still knows a protected chat when Teams shows nothing but its name', async () => {
    const { fake } = session;
    const [bob, carol] = [fake.direct('Alice', 'Bob'), fake.direct('Alice', 'Carol')];
    const alice = await session.launchUser('Alice');
    await giveKey(alice, makeKey());
    await setUpChat(alice, { id: bob, title: 'Bob' }, [makeKey()]);
    await goTo(alice, bob, 'on');
    await alice.page.evaluate(() => {
      const strip = () => {
        document.querySelector('[id^="chat-header-"]')?.removeAttribute('id');
        for (const tab of document.querySelectorAll('[role="tab"][value]')) tab.removeAttribute('value');
        for (const button of document.querySelectorAll('[data-track-thread-id]')) button.removeAttribute('data-track-thread-id');
      };
      strip();
      new MutationObserver(strip).observe(document, { subtree: true, childList: true, attributes: true });
    });
    await sendSecure(alice, 'vẫn là mật');
    await until('the message arrives', () => fake.texts(bob).length === 1);
    expect(await decrypt(alice, fake.texts(bob)[0] ?? '')).toBe('vẫn là mật');

    // A chat that is not protected is not taken for one that is.
    await alice.page.click(`[data-mock-chat="${carol}"]`);
    await barShows(alice, 'no-recipient');
    await alice.typeInTeams('tin thường');
    await alice.page.keyboard.press('Enter');
    await until('the plain message arrives', () => fake.texts(carol).length === 1);
    expect(fake.messagesPosted()).toHaveLength(2);
  });

  it('sends nothing while the box still belongs to the chat before', async () => {
    const { fake } = session;
    const [bob, carol] = [fake.direct('Alice', 'Bob'), fake.direct('Alice', 'Carol')];
    const alice = await session.launchUser('Alice', { switchDelay: 1_500 });
    await giveKey(alice, makeKey());
    await setUpChat(alice, { id: bob, title: 'Bob' }, [makeKey()]);
    await setUpChat(alice, { id: carol, title: 'Carol' }, [makeKey()]);

    await goTo(alice, bob, 'on');
    const input = alice.ui.bar('secure-input');
    await input.type('chỉ cho Bob');
    await input.waitValue('chỉ cho Bob');
    await alice.openChat(carol);
    await barShows(alice, 'switching', 1_400);
    await alice.page.keyboard.press('Enter');
    await alice.composerIn(carol);
    await barShows(alice, 'on');
    await input.waitValue('');
    expect(fake.messagesPosted()).toEqual([]);

    await sendSecure(alice, 'chỉ cho Carol');
    await until('the message to Carol arrives', () => fake.texts(carol).length === 1);
    await goTo(alice, bob, 'on');
    await input.waitValue('chỉ cho Bob');
    await input.focus();
    await alice.page.keyboard.press('Enter');
    await until('the message to Bob arrives', () => fake.texts(bob).length === 1);
    expect(await decrypt(alice, fake.texts(carol)[0] ?? '')).toBe('chỉ cho Carol');
    expect(await decrypt(alice, fake.texts(bob)[0] ?? '')).toBe('chỉ cho Bob');
    expect(fake.messagesPosted()).toHaveLength(2);
  });

  it('never sends to the next chat when the change comes right after Enter', async () => {
    const { fake } = session;
    const [bob, carol] = [fake.direct('Alice', 'Bob'), fake.direct('Alice', 'Carol')];
    const alice = await session.launchUser('Alice');
    await giveKey(alice, makeKey());
    await setUpChat(alice, { id: bob, title: 'Bob' }, [makeKey()]);
    await goTo(alice, bob, 'on');
    const input = alice.ui.bar('secure-input');
    await input.type('gửi rồi đổi chat ngay');
    await alice.page.keyboard.press('Enter');
    await goTo(alice, carol, 'no-recipient');
    await goTo(alice, bob, 'on');
    // Either it was sent once, or it was not sent and the text is still there.
    await until('the message is either sent or kept', async () => {
      const [sent, kept] = [fake.texts(bob).length, await input.value()];
      return (sent === 1 && kept === '') || (sent === 0 && kept === 'gửi rồi đổi chat ngay');
    });
    expect(fake.texts(carol)).toEqual([]);
    expect(fake.draft(carol, 'Alice')).toBe('');
    expect(fake.posted.filter((entry) => entry.text !== '' && !entry.text.startsWith(MARKER))).toEqual([]);
  });

  it('follows the switch in the popup', async () => {
    const { fake } = session;
    const chat = fake.direct('Alice', 'Bob');
    const alice = await session.launchUser('Alice');
    await giveKey(alice, makeKey());
    await setUpChat(alice, { id: chat, title: 'Bob' }, [makeKey()], false);
    await goTo(alice, chat, 'off');
    await turnOn(alice);
    const popup = await alice.openExtensionPage('popup.html');
    await ref(popup, 'conversation-list').filter({ hasText: 'Bob' }).waitFor();
    await ref(popup, 'conversation-toggle').click();
    await barShows(alice, 'off');
  });
});
