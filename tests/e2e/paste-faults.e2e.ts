/** An editor of Teams that handles a paste in another way than expected. */
import { describe, expect, it } from 'vitest';
import { MARKER } from '../../src/shared/constants';
import { describeError } from '../../src/shared/errors';
import { codeOf, decrypt, giveKey, goTo, setUpChat } from './support/actions';
import type { LaunchOptions } from './support/browser';
import { makeKey } from './support/keys';
import { useSession } from './support/session';
import { until } from './support/wait';

const session = useSession();
const [aliceKey, bobKey] = [makeKey(), makeKey()];

/** The marker and one block of code, with nothing before, between or after them. */
const WHOLE_MESSAGE = new RegExp(`^${MARKER.replace(/[$|]/g, '\\$&')}\nE1\\{[A-Za-z0-9+/]+={0,2}\\}$`);

/** Alice in her protected chat with Bob. */
async function start(options?: LaunchOptions) {
  const { fake } = session;
  const chat = fake.direct('Alice', 'Bob');
  const alice = await session.launchUser('Alice', options);
  await giveKey(alice, aliceKey);
  await setUpChat(alice, { id: chat, title: 'Bob' }, [bobKey]);
  await goTo(alice, chat, 'on');
  return { fake, alice, chat, input: alice.ui.bar('secure-input') };
}

describe('an editor that takes in a paste late or two times', () => {
  const faults: LaunchOptions[] = [
    { pasteDelay: 50 },
    { pasteDelay: 150 },
    { pasteDelay: 250 },
    { pasteDelay: 450 },
    { pasteDelay: 900 },
    { pasteTwice: true },
    { pasteTwice: true, pasteDelay: 150 },
  ];
  it.each(faults)('leads to one correct message each, or to an error that a second try gets over: %o', async (fault) => {
    const { fake, alice, chat, input } = await start(fault);
    const texts = ['tin một', 'tin hai', 'tin ba'];
    for (const [index, text] of texts.entries()) {
      await input.type(text);
      for (let sent = false, tries = 0; !sent; tries++) {
        expect(tries, `tries to send "${text}"`).toBeLessThan(4);
        await alice.page.keyboard.press('Enter');
        await input.waitValue('');
        sent = await until('the message is sent or given back', async () => {
          if (fake.texts(chat).length > index) return 'sent';
          return (await input.value()) === text ? 'back' : null;
        }, { timeout: 15_000 }) === 'sent';
        if (!sent) expect(await alice.ui.bar('secure-error').text()).toBe(describeError('COMPOSER_WRITE_FAILED'));
      }
    }
    await until("nothing is left in Teams' box", async () => (await alice.teamsBox()) === '');
    for (const text of fake.texts(chat)) expect(text).toMatch(WHOLE_MESSAGE);
    expect(await Promise.all(fake.texts(chat).map((text) => decrypt(alice, text)))).toEqual(texts);
    expect(fake.messagesPosted()).toHaveLength(texts.length);
    // An editor that is only a little slow is worth waiting for: people without the extension need the block.
    const isSlow = !fault.pasteTwice && (fault.pasteDelay ?? 0) <= 250;
    if (isSlow) for (const { html } of fake.messagesPosted()) expect(codeOf(html)).toMatch(/^E1\{/);
  });
});
