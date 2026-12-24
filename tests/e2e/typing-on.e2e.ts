/** Writing the next message while the ones before go out as code blocks through Teams' own box. */
import type { CDPSession } from 'playwright-core';
import { describe, expect, it } from 'vitest';
import { codeOf, decrypt, giveKey, goTo, setUpChat } from './support/actions';
import type { LaunchOptions } from './support/browser';
import { typeText } from './support/closed-dom';
import { makeKey } from './support/keys';
import { useSession } from './support/session';
import { until } from './support/wait';

const session = useSession();
const [aliceKey, bobKey] = [makeKey(), makeKey()];

/** Alice with the caret in her input, and a count of how often it lost the focus since. */
async function start(options?: LaunchOptions) {
  const { fake } = session;
  const chat = fake.direct('Alice', 'Bob');
  const alice = await session.launchUser('Alice', options);
  await giveKey(alice, aliceKey);
  await setUpChat(alice, { id: chat, title: 'Bob' }, [bobKey]);
  await goTo(alice, chat, 'on');
  const input = alice.ui.bar('secure-input');
  await input.click();
  const blurs = await input.watchFocus();
  /** The texts of all messages so far; each has to be a code block where the editor makes them. */
  const received = async (count: number): Promise<string[]> => {
    await until(`${count} messages arrive`, () => fake.texts(chat).length >= count, { timeout: 20_000 });
    const blocks = fake.messagesPosted().filter(({ html }) => /^E1\{.+\}$/.test(codeOf(html)));
    expect(blocks).toHaveLength(options?.codeBlocks === false ? 0 : fake.messagesPosted().length);
    return Promise.all(fake.texts(chat).map((text) => decrypt(alice, text)));
  };
  return { fake, alice, page: alice.page, input, blurs, received };
}

/** One step of an input method: `text` is the word as it is so far, not yet final. */
const compose = (cdp: CDPSession, text: string) =>
  cdp.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });

describe('typing on', () => {
  it('loses no character and never the focus', async () => {
    const { page, input, blurs, received } = await start();
    const texts = Array.from({ length: 8 }, (_, i) => `tin ${i + 1}, viết liền tay không nghỉ`);
    for (const text of texts) {
      await typeText(page, text);
      await page.keyboard.press('Enter');
    }
    let rest = '';
    // Until the last one is out, so that every paste and every click falls into the typing.
    while (session.fake.messagesPosted().length < texts.length) {
      await typeText(page, 'chữ ');
      rest += 'chữ ';
    }
    expect(await received(texts.length)).toEqual(texts);
    expect(await input.value()).toBe(rest);
    expect(await blurs()).toBe(0);
    // The count does count.
    await page.click('[data-tid="chat-title"]');
    await until('the input has lost the focus', async () => (await blurs()) === 1);
  });

  it('does not break a syllable that the input method is still working on', async () => {
    // The first message is slow, so the second goes into Teams' box in the middle of the word.
    const { alice, page, input, blurs, received } = await start({ ignoreClicks: 1, pasteDelay: 150 });
    const cdp = await page.context().newCDPSession(page);
    await typeText(page, 'một');
    await page.keyboard.press('Enter');
    await typeText(page, 'hai');
    await page.keyboard.press('Enter');
    await typeText(page, 'ba ');
    expect(session.fake.messagesPosted()).toEqual([]);
    for (const text of ['t', 'ti', 'tiê']) await compose(cdp, text);
    expect(await received(2)).toEqual(['một', 'hai']);
    await input.waitValue('ba tiê');
    for (const text of ['tiên', 'tiêng', 'tiếng']) await compose(cdp, text);
    await cdp.send('Input.insertText', { text: 'tiếng' });
    await typeText(page, ' Việt');
    await input.waitValue('ba tiếng Việt');
    expect(await blurs()).toBe(0);
    expect(await alice.teamsBox()).toBe('');
    await page.keyboard.press('Enter');
    expect(await received(3)).toEqual(['một', 'hai', 'ba tiếng Việt']);
  });

  it('loses neither a character nor the focus where the editor makes no code block', async () => {
    const { page, input, blurs, received } = await start({ codeBlocks: false });
    const texts = ['tin 1, viết liền tay', 'tin 2, không nghỉ', 'tin 3, vẫn đang gõ'];
    for (const text of texts) {
      await typeText(page, text);
      await page.keyboard.press('Enter');
    }
    await typeText(page, 'viết dở');
    expect(await received(texts.length)).toEqual(texts);
    await input.waitValue('viết dở');
    expect(await blurs()).toBe(0);
  });
});
