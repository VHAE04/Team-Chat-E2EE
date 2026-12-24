import type { Page } from 'playwright-core';
import { describe, expect, it } from 'vitest';
import { MARKER } from '../../src/shared/constants';
import { describeError } from '../../src/shared/errors';
import type { EditorElement } from './mock/protocol';
import { barShows, decrypt, encrypt, giveKey, goTo, reads, setUpChat, turnOn } from './support/actions';
import type { LaunchOptions, TeamsUser } from './support/browser';
import { typeText } from './support/closed-dom';
import { makeKey } from './support/keys';
import { useSession } from './support/session';
import { until } from './support/wait';

const session = useSession();
/** Making a key takes a while, and these tests are not about keys. */
const [aliceKey, bobKey, carolKey] = [makeKey(), makeKey(), makeKey()];

/** Alice with two protected chats and a plain one; the chat with Bob is open. */
async function start(options?: LaunchOptions) {
  const { fake } = session;
  const [bob, carol, dung] = [fake.direct('Alice', 'Bob'), fake.direct('Alice', 'Carol'), fake.direct('Alice', 'Dũng')];
  const alice = await session.launchUser('Alice', options);
  await giveKey(alice, aliceKey);
  await setUpChat(alice, { id: bob, title: 'Bob' }, [bobKey]);
  await setUpChat(alice, { id: carol, title: 'Carol' }, [carolKey]);
  await goTo(alice, bob, 'on');
  return { fake, alice, bob, carol, dung, input: alice.ui.bar('secure-input') };
}

/** Types into whatever has the focus, and sends. */
async function write(user: TeamsUser, text: string): Promise<void> {
  await typeText(user.page, text);
  await user.page.keyboard.press('Enter');
}

/** Waits for `count` messages in a chat and returns what they say. */
async function received(user: TeamsUser, chat: string, count: number): Promise<string[]> {
  await until(`${count} messages arrive`, () => session.fake.texts(chat).length >= count);
  return Promise.all(session.fake.texts(chat).map((wire) => decrypt(user, wire)));
}

function nothingPlainWasPosted(): void {
  expect(session.fake.posted.filter(({ text }) => text.trim() !== '' && !text.startsWith(MARKER))).toEqual([]);
}

const clickInList = (user: TeamsUser, chat: string) => user.page.click(`[data-mock-chat="${chat}"]`);

const focused = (page: Page) =>
  page.evaluate(() => document.activeElement?.id || document.activeElement?.localName || '');

/** Our own input is in a closed shadow root: from outside the bar as a whole has the focus. */
const inputGetsFocus = (user: TeamsUser) =>
  until('the encrypted input gets the focus', async () => (await focused(user.page)) === 'tce-bar', { timeout: 1_500 });

async function addSearchBox(page: Page): Promise<void> {
  await page.evaluate(() => {
    const search = document.createElement('input');
    search.id = 'search';
    search.style.cssText = 'position: fixed; top: 4px; right: 4px';
    document.body.append(search);
  });
}

const searchText = (page: Page) => page.$eval('#search', (search) => (search as HTMLInputElement).value);

/** Lets Teams move the focus to its box only some time after the chat was opened. */
async function delayTeamsFocus(page: Page, ms: number): Promise<() => Promise<unknown>> {
  await page.$eval(
    '[data-tid="ckeditor"]',
    (element, delay) => {
      const { view } = (element as EditorElement).ckeditorInstance.editing;
      const focus = view.focus.bind(view);
      view.focus = () => {
        setTimeout(() => {
          focus();
          document.documentElement.dataset.lateFocus = 'done';
        }, delay);
      };
    },
    ms,
  );
  return () => page.waitForSelector('html[data-late-focus="done"]');
}

/** A "Reply" button that puts the quoted message into the editor as one block, as Teams does. */
async function addReplyButton(page: Page, author: string, text: string): Promise<void> {
  await page.evaluate(
    ([name = '', quoted = '']) => {
      const { ckeditorInstance: editor } = document.querySelector('[data-tid="ckeditor"]') as EditorElement;
      // The part of CKEditor's API that nothing else in the tests needs.
      const { model, conversion } = editor as any;
      model.schema.register('quote', { inheritAllFrom: '$blockObject' });
      const view = (_item: unknown, { writer }: any) =>
        writer.createRawElement(
          'div',
          { role: 'group', 'data-message-object': '', contenteditable: 'false' },
          (group: HTMLElement) => {
            const [card, from, body] = ['div', 'span', 'div'].map((tag) => document.createElement(tag)) as [
              HTMLElement,
              HTMLElement,
              HTMLElement,
            ];
            card.dataset.tid = 'quoted-reply-card';
            from.textContent = name;
            body.textContent = quoted;
            card.append(from, body);
            group.append(card);
          },
        );
      for (const target of ['editingDowncast', 'dataDowncast']) conversion.for(target).elementToElement({ model: 'quote', view });
      const reply = document.createElement('button');
      reply.id = 'reply';
      reply.textContent = 'Reply';
      reply.style.cssText = 'position: fixed; top: 4px; right: 4px';
      reply.addEventListener('click', () => {
        model.change((writer: any) => writer.insert(writer.createElement('quote'), model.document.getRoot(), 0));
        editor.editing.view.focus();
      });
      document.body.append(reply);
    },
    [author, text],
  );
}

describe('writing without waiting', () => {
  it('delivers ten messages typed in one go, whole, once and in order', async () => {
    const { fake, alice, bob, input } = await start();
    const texts = Array.from({ length: 10 }, (_, i) => `tin số ${i + 1}: mai họp nhé${i % 4 === 3 ? '\ndòng hai' : ''}`);
    await input.click();
    for (const text of texts) await write(alice, text);
    await typeText(alice.page, 'đang viết dở');
    expect(await received(alice, bob, 10)).toEqual(texts);
    await input.waitValue('đang viết dở');
    expect(fake.messagesPosted()).toHaveLength(10);
    nothingPlainWasPosted();
  });

  it('keeps what is typed while Teams ignores the first click', async () => {
    const { fake, alice, bob, input } = await start({ ignoreClicks: 1 });
    await input.click();
    await write(alice, 'alo');
    expect(await input.value()).toBe('');
    await write(alice, 'mai họp lúc 9 giờ');
    await typeText(alice.page, 'ở phòng');
    await until('the bar says that it is sending', async () => (await alice.ui.dump()).includes('Đang gửi… Đừng đóng trang này.'));
    expect(fake.messagesPosted()).toEqual([]);
    await write(alice, ' 3');
    expect(await received(alice, bob, 3)).toEqual(['alo', 'mai họp lúc 9 giờ', 'ở phòng 3']);
    await until('the bar is done', async () => !(await alice.ui.dump()).includes('Đang gửi…'));
    expect(await alice.ignoredClicks()).toBe(1);
    expect(await input.value()).toBe('');
    expect(fake.messagesPosted()).toHaveLength(3);
  });

  it('gives everything back in order when a send fails, and says why', async () => {
    const { fake, alice, bob, input } = await start({ ignoreClicks: 1 });
    await input.click();
    await write(alice, 'một');
    await write(alice, 'hai');
    await typeText(alice.page, 'ba');
    await until('Teams has ignored a click', async () => (await alice.ignoredClicks()) === 1);
    // A file that Teams was still preparing turns up in its box.
    await alice.page.$eval('[data-tid="newMessageCommands-FilePicker"]', (button) => (button as HTMLElement).click());
    await input.waitValue('một\nhai\nba');
    await typeText(alice.page, ' bốn');
    await input.waitValue('một\nhai\nba bốn');
    expect(await alice.ui.bar('secure-error').text()).toBe(describeError('ATTACHMENT'));
    expect(fake.messagesPosted()).toEqual([]);

    await alice.page.$eval('[data-tid="file-chiclet-close"]', (button) => (button as HTMLElement).click());
    await alice.page.keyboard.press('Enter');
    expect(await received(alice, bob, 1)).toEqual(['một\nhai\nba bốn']);
    await alice.ui.bar('secure-error').waitHidden();
    nothingPlainWasPosted();
  });

  it('sends the messages for the next chat although one for the chat before failed', async () => {
    const { fake, alice, bob, carol, input } = await start({ ignoreClicks: 1 });
    await input.click();
    await write(alice, 'Bob 1');
    await write(alice, 'Bob 2');
    await until('Teams has ignored a click', async () => (await alice.ignoredClicks()) === 1);
    await clickInList(alice, carol);
    await inputGetsFocus(alice);
    await barShows(alice, 'on');
    await write(alice, 'Carol 1');
    await write(alice, 'Carol 2');
    await alice.ui.get('tce-toast', 'toast-text').waitText(describeError('MAYBE_SENT'));
    expect(await received(alice, carol, 2)).toEqual(['Carol 1', 'Carol 2']);
    await goTo(alice, bob, 'on');
    await input.waitValue('Bob 1\nBob 2');
    await alice.ui.bar('secure-error').waitText(describeError('MAYBE_SENT'));
    expect(fake.texts(bob)).toEqual([]);
    expect(fake.messagesPosted()).toHaveLength(2);
  });
});

describe('the focus', () => {
  it('is in the encrypted input after a click on another protected chat', async () => {
    const { alice, bob, carol, input } = await start();
    await input.type('nháp cho Bob');
    await clickInList(alice, carol);
    await inputGetsFocus(alice);
    await write(alice, 'chào Carol');
    expect(await received(alice, carol, 1)).toEqual(['chào Carol']);
    await clickInList(alice, bob);
    await inputGetsFocus(alice);
    await write(alice, ', viết tiếp');
    expect(await received(alice, bob, 1)).toEqual(['nháp cho Bob, viết tiếp']);
  });

  it('follows the user from a plain chat, whether Teams moves it at once or late', async () => {
    const { fake, alice, bob, carol, dung } = await start();
    await goTo(alice, dung, 'no-recipient');
    // The very first keys still land in Teams' box, before it is covered.
    await clickInList(alice, bob);
    await write(alice, 'gõ ngay sau khi bấm');
    expect(await received(alice, bob, 1)).toEqual(['gõ ngay sau khi bấm']);

    await goTo(alice, dung, 'no-recipient');
    const lateFocus = await delayTeamsFocus(alice.page, 300);
    await clickInList(alice, carol);
    await inputGetsFocus(alice);
    await typeText(alice.page, 'trước');
    await lateFocus();
    await write(alice, ' và sau');
    expect(await received(alice, carol, 1)).toEqual(['trước và sau']);
    expect(fake.messagesPosted()).toHaveLength(2);
    // What the user typed in the first moment went into Teams' own draft; nothing after that did.
    expect(fake.draftsPosted().filter(({ chatId, text }) => chatId === carol && !text.startsWith(MARKER) && text !== '')).toEqual([]);
  });

  it('stays in the search box, also when a chat opens or a message goes out meanwhile', async () => {
    const { alice, bob, carol, input } = await start({ ignoreClicks: 1 });
    await addSearchBox(alice.page);
    await input.click();
    await write(alice, 'gửi chậm');
    await alice.page.click('#search');
    await typeText(alice.page, 'tìm');
    expect(await received(alice, bob, 1)).toEqual(['gửi chậm']);
    await until('the bar is done', async () => (await alice.ui.bar('toggle').attribute('aria-disabled')) === null);
    await typeText(alice.page, ' người');
    // A script's click leaves the focus where it is, as a chat opened with a shortcut does.
    await alice.page.$eval(`[data-mock-chat="${carol}"]`, (entry) => (entry as HTMLElement).click());
    await alice.composerIn(carol);
    await until('the input is ready for Carol', async () => (await alice.ui.bar('status').text()).includes('Carol'));
    await typeText(alice.page, ' quen');
    expect(await searchText(alice.page)).toBe('tìm người quen');
    expect(await input.value()).toBe('');
  });
});

describe('text in Teams\' own box', () => {
  it('"Reply" on an encrypted message leaves only an empty input with the focus', async () => {
    const { fake, alice, bob, input } = await start();
    const wire = await encrypt(alice, bob, 'câu hỏi mật');
    await reads(alice, fake.postWire(bob, 'Bob', wire), 'câu hỏi mật');
    await addReplyButton(alice.page, 'Bob', wire);
    await input.type('đang viết');
    for (const [index, answer] of [' câu trả lời', 'câu nữa'].entries()) {
      await alice.page.click('#reply');
      await inputGetsFocus(alice);
      await until('the quote is gone from the box', async () => (await alice.teamsBox()) === '');
      await write(alice, answer);
      await received(alice, bob, index + 2);
      await until('the bar is done', async () => (await alice.ui.bar('toggle').attribute('aria-disabled')) === null);
    }
    await input.waitValue('');
    expect((await received(alice, bob, 3)).slice(1)).toEqual(['đang viết câu trả lời', 'câu nữa']);
  });

  it('keeps the answer written under such a quote when encryption is turned on', async () => {
    const { fake, alice, bob, input } = await start();
    const wire = await encrypt(alice, bob, 'câu hỏi mật');
    await reads(alice, fake.postWire(bob, 'Bob', wire), 'câu hỏi mật');
    await alice.ui.bar('toggle').click();
    await barShows(alice, 'off');
    await addReplyButton(alice.page, 'Bob', wire);
    await alice.page.click('#reply');
    await alice.page.keyboard.press('Control+End');
    await typeText(alice.page, 'trả lời của tôi');
    expect(await alice.teamsBox()).toContain('quoted-reply-card');
    await turnOn(alice);
    await input.waitValue('trả lời của tôi');
    expect(await alice.teamsBox()).toBe('');
    await write(alice, ' đây');
    expect((await received(alice, bob, 2)).at(-1)).toBe('trả lời của tôi đây');
  });

  it('stays there while nothing says that the box is this chat\'s', async () => {
    const { fake, alice, bob, dung, input } = await start({ switchDelay: 400 });
    await goTo(alice, dung, 'no-recipient');
    await alice.typeInTeams('riêng cho Dũng');
    await alice.page.evaluate(() => {
      const strip = () => document.querySelector('[data-track-thread-id]')?.removeAttribute('data-track-thread-id');
      strip();
      new MutationObserver(strip).observe(document, { subtree: true, childList: true, attributes: true });
    });
    await clickInList(alice, bob);
    // The header names Bob already; the box follows later, and nothing on it says so.
    await barShows(alice, 'on');
    await until('the box has changed to Bob', async () => (await alice.teamsBox()) === '');
    expect(await input.value()).toBe('');
    expect(fake.draft(dung, 'Alice')).toBe('riêng cho Dũng');
    expect(fake.messagesPosted()).toEqual([]);
  });
});

describe('the check of the page', () => {
  it('can be opened before there is a key, and closes when the chat can be set up', async () => {
    const { fake } = session;
    const chat = fake.direct('Alice', 'Bob');
    const alice = await session.launchUser('Alice');
    await goTo(alice, chat, 'no-identity');
    const panel = alice.ui.bar('key-panel');
    await panel.waitHidden();
    await alice.ui.bar('open-keys').waitText('Kiểm tra');
    await alice.ui.bar('open-keys').click();
    await alice.ui.bar('diagnose').click();
    await alice.ui.bar('diagnose-result').waitText('✓ Mã cuộc chat');
    expect(await alice.ui.bar('key-input').visible()).toBe(false);
    await giveKey(alice, aliceKey);
    await barShows(alice, 'no-recipient');
    await panel.waitHidden();
  });
});
