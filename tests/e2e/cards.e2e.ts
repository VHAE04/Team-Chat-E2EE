/** Key cards and the look of messages: what stays in view, what a card offers, and its colours. */
import { describe, expect, it } from 'vitest';
import { SELF_CHAT_ID } from '../../src/shared/constants';
import { publicKeyWire } from '../../src/shared/wire';
import { barShows, encrypt, giveKey, goTo, importInOptions, reads, ref, sendSecure, setUpChat, turnOn } from './support/actions';
import type { TeamsUser } from './support/browser';
import { makeKey, type TestKey } from './support/keys';
import { useSession } from './support/session';
import { until } from './support/wait';

const session = useSession();

const LIST = '[data-tid="message-pane-list-viewport"]';
const MINE = 'Đây là public key của bạn.';
const SENT = 'Khoá này do bạn gửi đi, không phải khoá của người kia.';
const SHARED = 'Khoá này trùng với khoá của bạn';
const IN_USE = 'Đang dùng khoá này cho cuộc chat này.';
const DIFFERS = 'Khoá này khác với khoá đang lưu';

const lines = (count: number, name: string) => Array.from({ length: count }, (_, i) => `${name}, dòng ${i + 1}`).join('\n');

/** The message somebody sends with the button that shares their key. */
function keyMessage(key: TestKey): string {
  return publicKeyWire(key.publicPem.replace(/-----[^-]+-----|\s/g, ''));
}

/** Pixels of the list below what is on screen. */
function hiddenBelow(user: TeamsUser): Promise<number> {
  return user.page.$eval(LIST, (list) => list.scrollHeight - list.scrollTop - list.clientHeight);
}

async function showsEnd(user: TeamsUser, when: string): Promise<void> {
  let hidden = NaN;
  const probe = async () => (hidden = await hiddenBelow(user)) < 2;
  await until(`the list shows its end ${when}`, probe, { timeout: 2_000, details: async () => `${hidden} px are below it` });
  expect(await user.page.$eval(LIST, (list) => list.scrollHeight > list.clientHeight), 'the list is long enough to scroll').toBe(true);
}

/** Alice with a key; what she encrypts for herself can be posted in anybody's name. */
async function aliceWithKey(options?: { switchDelay?: number }) {
  const alice = await session.launchUser('Alice', options);
  await giveKey(alice, makeKey());
  await setUpChat(alice, { id: SELF_CHAT_ID, title: 'Alice' }, []);
  return { alice, wire: (text: string) => encrypt(alice, SELF_CHAT_ID, text) };
}

/** The contrast between the text of one of our labels and the bubble Teams paints behind it. */
async function labelContrast(user: TeamsUser, mid: string): Promise<number> {
  const cdp = await user.page.context().newCDPSession(user.page);
  try {
    interface Node { backendNodeId: number; attributes?: string[]; children?: Node[]; shadowRoots?: Node[] }
    const find = (node: Node, name: string, value: string): Node | null => {
      const at = node.attributes?.indexOf(name) ?? -1;
      if (at >= 0 && node.attributes?.[at + 1] === value) return node;
      for (const child of [...(node.shadowRoots ?? []), ...(node.children ?? [])]) {
        const found = find(child, name, value);
        if (found) return found;
      }
      return null;
    };
    const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true });
    const bubble = find(root, 'data-mid', mid);
    const label = bubble && find(bubble, 'data-ref', 'label');
    if (!label) throw new Error(`Message ${mid} has no label`);
    const { object } = await cdp.send('DOM.resolveNode', { backendNodeId: label.backendNodeId });
    const { result } = await cdp.send('Runtime.callFunctionOn', {
      ...(object.objectId === undefined ? {} : { objectId: object.objectId }),
      functionDeclaration: 'function () { return getComputedStyle(this).color; }',
      returnByValue: true,
    });
    const background = await user.bubble(mid).evaluate((element) => getComputedStyle(element).backgroundColor);
    const luminance = (color: string) => {
      const [r = 0, g = 0, b = 0] = (color.match(/\d+/g) ?? []).map((part) => {
        const value = Number(part) / 255;
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const [dark = 0, light = 0] = [luminance(String(result.value)), luminance(background)].sort((a, b) => a - b);
    return (light + 0.05) / (dark + 0.05);
  } finally {
    await cdp.detach();
  }
}

describe('a list that shows its end', () => {
  it.each(['none', 'auto'])('goes on showing it when encrypted messages come and are opened (overflow-anchor: %s)', async (anchor) => {
    const { fake } = session;
    const chat = fake.direct('Alice', 'Bob');
    const { alice, wire } = await aliceWithKey();
    await alice.page.addStyleTag({ content: `.viewport { overflow-anchor: ${anchor} !important; }` });
    for (let i = 0; i < 6; i++) fake.postWire(chat, i % 2 ? 'Alice' : 'Bob', await wire(lines(12, `tin ${i}`)));
    await alice.openChat(chat);
    await reads(alice, fake.mids(chat).at(-1) ?? '', lines(12, 'tin 5'));
    await showsEnd(alice, 'after the chat was opened');

    const long = fake.postWire(chat, 'Bob', await wire(lines(25, 'tin dài')));
    await reads(alice, long, lines(25, 'tin dài'));
    await showsEnd(alice, 'after a long message');
    const short = fake.postWire(chat, 'Bob', await wire('một dòng'));
    await reads(alice, short, 'một dòng');
    await showsEnd(alice, 'after a short message');
  });

  it('goes on showing it when the list corrects the height of rows out of sight', async () => {
    const { fake } = session;
    const chat = fake.direct('Alice', 'Bob');
    const { alice, wire } = await aliceWithKey();
    // The list remembers how high these were with their encrypted text, which is much higher.
    for (let i = 0; i < 30; i++) {
      if (i % 5) fake.post(chat, 'Bob', `tin thường ${i}`);
      else fake.postWire(chat, 'Bob', await wire(`tin mật ${i}`));
    }
    const last = fake.mids(chat)[25] ?? '';
    // A busy page: the list hears a little later which rows are out of sight, and how high they were.
    await alice.page.evaluate(() => {
      window.IntersectionObserver = class extends IntersectionObserver {
        constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
          super((entries, observer) => void setTimeout(() => callback(entries, observer), 60), options);
        }
      };
    });
    // From the second time on everything is decrypted at once.
    for (let round = 0; round < 3; round++) {
      await alice.openChat(SELF_CHAT_ID);
      await alice.openChat(chat);
      await reads(alice, last, 'tin mật 25');
      await showsEnd(alice, `after opening ${round + 1}`);
    }
  });

  it('goes on showing it when a key card at the end grows', async () => {
    const { fake } = session;
    const chat = fake.direct('Alice', 'Bob');
    const [saved, sent] = [makeKey(), makeKey()];
    // The box follows the header later, so the card first cannot say what the key means for the chat.
    const { alice } = await aliceWithKey({ switchDelay: 700 });
    await setUpChat(alice, { id: chat, title: 'Bob' }, [saved], false);
    for (let i = 0; i < 20; i++) fake.post(chat, 'Bob', `tin thường ${i}`);
    const card = fake.postWire(chat, 'Bob', keyMessage(sent));
    await alice.openChat(SELF_CHAT_ID);
    await alice.composerIn(SELF_CHAT_ID);
    await alice.openChat(chat);
    await alice.ui.message(card, 'use-key').waitVisible();
    await alice.ui.message(card, 'key-status').waitText(DIFFERS);
    await showsEnd(alice, 'after the warning appeared');
    await alice.ui.message(card, 'use-key').click();
    await alice.ui.message(card, 'use-key').waitText('Thay khoá đang lưu');
    await showsEnd(alice, 'after the question to confirm');
  });

  it('goes on showing it when our bar takes room from it', async () => {
    const { fake } = session;
    const chat = fake.direct('Alice', 'Bob');
    for (let i = 0; i < 30; i++) fake.post(chat, 'Bob', `tin ${i}`);
    const { alice } = await aliceWithKey();
    await setUpChat(alice, { id: chat, title: 'Bob' }, [makeKey()], false);
    await goTo(alice, chat, 'off');
    await alice.page.$eval(LIST, (list) => (list.scrollTop = list.scrollHeight));
    await turnOn(alice);
    await showsEnd(alice, 'after encryption was turned on');
    await alice.ui.bar('open-keys').click();
    await until('the key panel is open', () => alice.ui.bar('key-input').visible());
    await showsEnd(alice, 'with the key panel open');
    await alice.ui.bar('open-keys').click();
    await alice.ui.bar('secure-input').type(lines(6, 'tin dài'));
    await showsEnd(alice, 'with a long text in the input');

    // Somebody who reads older messages is left where they are.
    await alice.page.$eval(LIST, (list) => (list.scrollTop = 100));
    await alice.ui.bar('open-keys').click();
    await until('the key panel is open', () => alice.ui.bar('key-input').visible());
    expect(await alice.page.$eval(LIST, (list) => list.scrollTop)).toBe(100);
  });

  it('is not moved when the user has scrolled up', async () => {
    const { fake } = session;
    const chat = fake.direct('Alice', 'Bob');
    const { alice, wire } = await aliceWithKey();
    for (let i = 0; i < 30; i++) fake.post(chat, 'Bob', `tin thường ${i}`);
    await alice.openChat(chat);
    await alice.bubble(fake.mids(chat).at(-1) ?? '').waitFor();
    await showsEnd(alice, 'after the chat was opened');
    // The stand-in scrolls down for every new message; Teams leaves a reader alone. The extension
    // has its own view of the element, so this stops only the page's script.
    await alice.page.$eval(LIST, (list) => {
      Object.defineProperty(list, 'scrollTop', { get: () => 0, set: () => undefined });
    });
    const top = () => alice.page.$eval(LIST, (list) => {
      const { get } = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop') ?? {};
      return get?.call(list) as number;
    });
    const before = await top();
    await alice.page.locator(LIST).hover();
    await alice.page.mouse.wheel(0, -80);
    await until('the list has scrolled', async () => (await top()) === before - 80);

    // Near enough to the visible part that the list keeps the new messages mounted.
    const next = fake.postWire(chat, 'Bob', await wire(lines(8, 'mới')));
    await reads(alice, next, lines(8, 'mới'));
    await alice.page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    expect(await top()).toBe(before - 80);
  });
});

describe('a key card', () => {
  it('lets two people with the same key pair follow the normal steps until both can read', async () => {
    const { fake } = session;
    const key = makeKey();
    const chat = fake.direct('Alice', 'Bob');
    const users = await Promise.all([session.launchUser('Alice'), session.launchUser('Bob')]);
    const [alice, bob] = users;
    await Promise.all(
      users.map(async (user) => {
        const options = await user.openOptions();
        await importInOptions(options, key.privatePem, key.publicPem);
        await ref(options, 'identity-fingerprint').filter({ hasText: key.shown }).waitFor();
        await options.close();
        await user.page.bringToFront();
        await goTo(user, chat, 'no-recipient');
      }),
    );
    for (const [index, user] of users.entries()) {
      await user.ui.bar('share-key').click();
      await until('the key arrives', () => fake.mids(chat).length === index + 1);
    }
    const [fromAlice = '', fromBob = ''] = fake.mids(chat);
    await Promise.all(
      ([[alice, fromAlice, fromBob], [bob, fromBob, fromAlice]] as const).map(async ([user, own, theirs]) => {
        await user.ui.message(own, 'key-status').waitText(MINE);
        expect(await user.ui.message(own, 'use-key').visible()).toBe(false);
        await user.ui.message(theirs, 'key-status').waitText(SHARED);
        await user.ui.message(theirs, 'use-key').click();
        await turnOn(user);
        await user.ui.message(theirs, 'key-status').waitText(IN_USE);
      }),
    );
    await sendSecure(alice, 'chào từ Alice');
    await until('the first message arrives', () => fake.mids(chat).length === 3);
    await sendSecure(bob, 'chào từ Bob');
    await until('the second message arrives', () => fake.mids(chat).length === 4);
    const [, , first = '', second = ''] = fake.mids(chat);
    await Promise.all(
      users.flatMap((user) => [reads(user, first, 'chào từ Alice'), reads(user, second, 'chào từ Bob')]),
    );
  });

  it('of the user\'s own lost key offers nothing, while the other person can accept the same key', async () => {
    const { fake } = session;
    const chat = fake.direct('Alice', 'Bob');
    const [lost, current] = [makeKey(), makeKey()];
    const mid = fake.postWire(chat, 'Alice', keyMessage(lost));
    const [alice, bob] = await Promise.all([session.launchUser('Alice'), session.launchUser('Bob')]);
    await Promise.all([giveKey(alice, current), giveKey(bob, makeKey())]);
    await Promise.all([goTo(alice, chat, 'no-recipient'), goTo(bob, chat, 'no-recipient')]);
    await alice.ui.message(mid, 'key-status').waitText(SENT);
    expect(await alice.ui.message(mid, 'use-key').visible()).toBe(false);
    await bob.ui.message(mid, 'use-key').click();
    await barShows(bob, 'off');
    expect((await bob.rpc('state.get', {})).conversations).toMatchObject([
      { id: chat, recipients: [{ fingerprint: lost.fingerprint }] },
    ]);
    await barShows(alice, 'no-recipient');
  });

  it('says that its key is in use once the message box has followed the change of chat', async () => {
    const { fake } = session;
    const chat = fake.direct('Alice', 'Bob');
    const key = makeKey();
    const mid = fake.postWire(chat, 'Bob', keyMessage(key));
    const { alice } = await aliceWithKey({ switchDelay: 700 });
    await setUpChat(alice, { id: chat, title: 'Bob' }, [key]);
    // The chat opened first may be any; what matters is a change into the one with the card.
    await alice.openChat(SELF_CHAT_ID);
    await alice.composerIn(SELF_CHAT_ID);
    await alice.openChat(chat);
    await alice.ui.message(mid, 'use-key').waitVisible();
    await alice.composerIn(chat);
    await alice.ui.message(mid, 'key-status').waitText(IN_USE, 2_000);
    expect(await alice.ui.message(mid, 'use-key').visible()).toBe(false);
  });
});

describe('messages on screen', () => {
  it('stay easy to read when Teams changes its theme, there and back', async () => {
    const { fake } = session;
    const chat = fake.direct('Alice', 'Bob');
    const { alice, wire } = await aliceWithKey();
    const good = await wire('đọc được');
    const mids = [
      fake.postWire(chat, 'Bob', good),
      fake.postWire(chat, 'Alice', good),
      fake.postWire(chat, 'Bob', good.slice(0, -40)),
      fake.postWire(chat, 'Bob', keyMessage(makeKey())),
    ];
    await alice.openChat(chat);
    await Promise.all(mids.map((mid, index) => alice.frame(mid, (['ok', 'ok', 'error', 'key'] as const)[index] ?? 'ok')));
    for (const theme of ['dark', 'light']) {
      await alice.page.evaluate((name) => (document.documentElement.dataset.theme = name), theme);
      // The next change of the page, whatever it is.
      fake.post(chat, 'Bob', `giờ là ${theme}`);
      for (const mid of mids) {
        await until(`message ${mids.indexOf(mid)} is readable in ${theme}`, async () => (await labelContrast(alice, mid)) >= 4.5, {
          timeout: 3_000,
          details: async () => `contrast ${await labelContrast(alice, mid)}`,
        });
      }
    }
  });

  it('are read without the text of a button Teams puts in them', async () => {
    const { fake } = session;
    const chat = fake.direct('Alice', 'Bob');
    const { alice, wire } = await aliceWithKey();
    const inner = `<p>${(await wire('tin có nút')).replaceAll('<', '&lt;').replaceAll('>', '&gt;')}</p><button type="button">See more</button>`;
    const plain = fake.postHtml(chat, 'Bob', inner, { copilotLayer: false });
    const wrapped = fake.postHtml(chat, 'Bob', inner, { copilotLayer: true });
    await alice.openChat(chat);
    await reads(alice, plain, 'tin có nút');
    await reads(alice, wrapped, 'tin có nút');
    expect((await alice.ui.message(plain, 'message-text').text()).trim()).toBe('tin có nút');
  });
});
