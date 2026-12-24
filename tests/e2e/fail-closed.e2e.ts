import { describe, expect, it } from 'vitest';
import { MARKER } from '../../src/shared/constants';
import { describeError } from '../../src/shared/errors';
import type { EditorElement } from './mock/protocol';
import { barShows, decrypt, giveKey, goTo, sendSecure, setUpChat, turnOn } from './support/actions';
import type { LaunchOptions, TeamsUser } from './support/browser';
import { makeKey } from './support/keys';
import { useSession } from './support/session';
import { until } from './support/wait';

const session = useSession();
const EDITOR = '[data-tid="ckeditor"]';

/** Alice in her protected chat with Bob. */
async function protectedChat(options?: LaunchOptions): Promise<{ alice: TeamsUser; chat: string }> {
  const chat = session.fake.direct('Alice', 'Bob');
  const alice = await session.launchUser('Alice', options);
  await giveKey(alice, makeKey());
  await setUpChat(alice, { id: chat, title: 'Bob' }, [makeKey()]);
  await goTo(alice, chat, 'on');
  return { alice, chat };
}

async function failsWith(alice: TeamsUser, text: string, error: string, timeout?: number): Promise<void> {
  const input = alice.ui.bar('secure-input');
  await input.type(text);
  await alice.page.keyboard.press('Enter');
  await alice.ui.bar('secure-error').waitText(error, timeout);
  await input.waitValue(text);
  expect(session.fake.messagesPosted()).toEqual([]);
}

describe('when something is wrong, nothing is sent', () => {
  it("blocks Enter and the send button of Teams' own box in a protected chat", async () => {
    const { fake } = session;
    const { alice, chat } = await protectedChat();
    // Text gets there without typing, for example from a draft written on another device. All in one
    // step, so that the extension has no chance to react to the text before it is sent.
    await alice.page.$eval(EDITOR, (element) => {
      const editor = (element as EditorElement).ckeditorInstance;
      editor.setData('<p>chữ thường</p>');
      for (const inert of document.querySelectorAll('[inert]')) inert.removeAttribute('inert');
      editor.editing.view.focus();
      const init = { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true, cancelable: true, composed: true };
      element.dispatchEvent(new KeyboardEvent('keydown', init));
      document.querySelector<HTMLElement>('[data-tid$="MessageCommands-send"]')?.click();
    });
    // The text is moved to the encrypted input together with the focus, so that Enter sends it from there.
    await alice.ui.bar('secure-input').waitValue('chữ thường');
    await alice.page.keyboard.press('Enter');
    // The server gets posts in order, so anything sent above would be there before this one.
    await until('the encrypted message arrives', () => fake.texts(chat).length >= 1);
    expect(fake.messagesPosted()).toHaveLength(1);
    expect(await decrypt(alice, fake.texts(chat)[0] ?? '')).toBe('chữ thường');
  });

  it('does not send while a file is attached, and does once it is gone', async () => {
    const { fake } = session;
    const { alice, chat } = await protectedChat();
    const press = (selector: string) => alice.page.$eval(selector, (button) => (button as HTMLElement).click());
    await press('[data-tid="newMessageCommands-FilePicker"]');
    await alice.page.waitForSelector('[data-tid="file-well"] [role="group"]');
    await failsWith(alice, 'kèm tệp', describeError('ATTACHMENT'));
    await press('[data-tid="file-chiclet-close"]');
    await alice.page.waitForSelector('[data-tid="file-well"]', { state: 'detached' });
    await alice.ui.bar('secure-input').focus();
    await alice.page.keyboard.press('Enter');
    await until('the message arrives', () => fake.texts(chat).length === 1);
    expect(await decrypt(alice, fake.texts(chat)[0] ?? '')).toBe('kèm tệp');
  });

  it("still sends when only the API of Teams' editor is out of reach", async () => {
    const { fake } = session;
    const { alice, chat } = await protectedChat();
    await alice.page.$eval(EDITOR, (element) => {
      Object.defineProperty(element, 'ckeditorInstance', { value: null, configurable: true, writable: true });
    });
    await sendSecure(alice, 'qua đường dán');
    await until('the message arrives', () => fake.texts(chat).length >= 1);
    expect(fake.messagesPosted()).toHaveLength(1);
    expect(await decrypt(alice, fake.texts(chat)[0] ?? '')).toBe('qua đường dán');
  });

  it("does not send when nothing can be written in Teams' editor", async () => {
    const { alice } = await protectedChat();
    await alice.page.$eval(EDITOR, (element) => {
      Object.defineProperty(element, 'ckeditorInstance', { value: null, configurable: true, writable: true });
      window.addEventListener('paste', (event) => event.stopImmediatePropagation(), true);
    });
    await failsWith(alice, 'không ghi được', describeError('COMPOSER_WRITE_FAILED'), 12_000);
    expect(session.fake.traffic.join('\n')).not.toContain('không ghi được');
  });

  it('sends exactly one message when Teams ignores the first clicks', async () => {
    const { fake } = session;
    const { alice, chat } = await protectedChat({ ignoreClicks: 2 });
    await sendSecure(alice, 'một');
    await until('the first message arrives', () => fake.texts(chat).length >= 1);
    expect(await alice.ignoredClicks()).toBe(2);
    await sendSecure(alice, 'hai');
    await until('the second message arrives', () => fake.texts(chat).length >= 2);
    const texts = await Promise.all(fake.texts(chat).map((wire) => decrypt(alice, wire)));
    expect(texts).toEqual(['một', 'hai']);
  });

  it('keeps the text and says so when Teams never takes the click', async () => {
    const { alice } = await protectedChat({ ignoreClicks: 10_000 });
    await failsWith(alice, 'không gửi được', describeError('SEND_FAILED'), 25_000);
    await until("the encrypted text is out of Teams' box", async () => (await alice.teamsBox()) === '');
  });

  it('cannot be turned on without keys, and takes only a public key for the other person', async () => {
    const { fake } = session;
    const chat = fake.direct('Alice', 'Bob');
    const [mine, his] = [makeKey(), makeKey()];
    const alice = await session.launchUser('Alice');
    const isOn = async () => (await alice.rpc('state.get', {})).conversations.some((entry) => entry.enabled);
    const toggle = alice.ui.bar('toggle');
    const tryToTurnOn = async () => {
      if (await toggle.visible()) await toggle.clickAnyway();
    };
    await goTo(alice, chat, 'no-identity');
    await tryToTurnOn();
    expect(await isOn()).toBe(false);
    await barShows(alice, 'no-identity');
    await giveKey(alice, mine);
    await barShows(alice, 'no-recipient');
    await tryToTurnOn();
    expect(await isOn()).toBe(false);
    await barShows(alice, 'no-recipient');
    expect(await toggle.attribute('aria-checked')).toBe('false');

    if (!(await alice.ui.bar('key-panel').visible())) await alice.ui.bar('open-keys').click();
    await alice.ui.bar('key-input').insert(his.privatePem);
    await alice.ui.bar('save-key').click();
    await alice.ui.bar('key-error').waitText(describeError('PRIVATE_KEY_GIVEN'));
    await barShows(alice, 'no-recipient');
    await alice.ui.bar('key-input').click();
    await alice.page.keyboard.press('Control+A');
    await alice.page.keyboard.insertText(his.publicPem);
    await alice.ui.bar('save-key').click();
    await turnOn(alice);
    await sendSecure(alice, 'giờ thì được');
    await until('the message arrives', () => fake.texts(chat).length === 1);
    expect(fake.texts(chat)[0]?.startsWith(MARKER)).toBe(true);
    expect(fake.traffic.join('\n')).not.toContain('PRIVATE KEY');
  });
});
