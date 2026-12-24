/** Saves pictures of the product to the folder in TCE_SCREENSHOTS; skipped when it is not set. */
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SELF_CHAT_ID } from '../../src/shared/constants';
import { publicKeyWire, wireLines } from '../../src/shared/wire';
import {
  barShows, decryptOnPage, encrypt, giveKey, goTo, pageDecrypted, reads, ref, sendSecure, setUpChat, turnOn,
} from './support/actions';
import { makeKey } from './support/keys';
import { DECRYPT_PAGE } from './support/paths';
import { useSession } from './support/session';
import { until } from './support/wait';

const session = useSession();
const folder = process.env.TCE_SCREENSHOTS;
const THEMES = ['light', 'dark'] as const;

function files(theme: string): (name: string) => { path: string } {
  const target = resolve(folder ?? '');
  mkdirSync(target, { recursive: true });
  return (name) => ({ path: join(target, `${name}-${theme}.png`) });
}

describe.skipIf(!folder)('pictures', () => {
  it.each(THEMES)('in the %s theme', async (theme) => {
    const { fake } = session;
    const file = files(theme);
    const chat = fake.direct('Alice', 'Bob');
    const alice = await session.launchUser('Alice', { theme });
    const bobKey = makeKey();
    await giveKey(alice, makeKey());
    await setUpChat(alice, { id: SELF_CHAT_ID, title: 'Alice (You)' }, []);
    await setUpChat(alice, { id: chat, title: 'Bob' }, [bobKey], false);

    const say = async (author: string, text: string) => fake.postWire(chat, author, await encrypt(alice, SELF_CHAT_ID, text));
    fake.post(chat, 'Bob', 'Tin này không mã hoá.');
    const card = fake.postWire(chat, 'Bob', publicKeyWire(bobKey.publicPem.replace(/-----[^-]+-----|\s/g, '')));
    await goTo(alice, chat, 'off');
    await alice.frame(card, 'key');
    await alice.page.screenshot(file('key-card'));
    await alice.page.screenshot(file('bar-off'));

    await say('Bob', 'Chiều nay họp lúc 3 giờ nhé 👍');
    await say('Alice', 'Được, mình gửi báo cáo trước:\n- doanh thu\n- chi phí');
    const last = await say('Bob', 'Cảm ơn bạn!');
    await reads(alice, last, 'Cảm ơn bạn!');
    await turnOn(alice);
    await alice.page.screenshot(file('conversation'));
    await alice.ui.bar('secure-input').type('Nội dung đang gõ, chỉ hai người đọc được');
    await alice.page.screenshot(file('bar-on'));
    await alice.ui.bar('open-keys').click();
    await alice.ui.bar('key-panel').waitVisible();
    await alice.page.screenshot(file('key-panel'));
    await barShows(alice, 'on');

    const options = await alice.openOptions();
    await ref(options, 'identity-fingerprint').waitFor();
    const picture = await options.screenshot({ ...file('options'), fullPage: true });
    expect(picture.length).toBeGreaterThan(1_000);
  });

  it.each(THEMES)('of a chat without the extension in the %s theme', async (theme) => {
    const { fake } = session;
    const file = files(theme);
    const chat = fake.direct('Alice', 'Bob');
    const [aliceKey, bobKey] = [makeKey(), makeKey()];
    const [alice, bob] = await Promise.all([
      session.launchUser('Alice', { theme }),
      session.launchUser('Bob', { theme, extension: false }),
    ]);
    await giveKey(alice, aliceKey);
    await setUpChat(alice, { id: chat, title: 'Bob' }, [bobKey]);
    fake.post(chat, 'Bob', 'Tin này không mã hoá.');
    await Promise.all([goTo(alice, chat, 'on'), bob.openChat(chat)]);
    await sendSecure(alice, 'Chiều nay họp lúc 3 giờ nhé 👍');
    await until('the message arrives', () => fake.mids(chat).length === 2);
    const mid = fake.mids(chat).at(-1) ?? '';
    await Promise.all([reads(alice, mid, 'họp lúc 3 giờ'), bob.bubble(mid).waitFor()]);
    await alice.page.screenshot(file('with-extension'));
    const picture = await bob.page.screenshot(file('without-extension'));
    expect(picture.length).toBeGreaterThan(1_000);
  });

  it.each(THEMES)('of the two places to decrypt in the %s theme', async (theme) => {
    const file = files(theme);
    const key = makeKey();
    const alice = await session.launchUser('Alice', { theme });
    await giveKey(alice, key);
    await setUpChat(alice, { id: SELF_CHAT_ID, title: 'Alice (You)' }, []);
    const { code } = wireLines(await encrypt(alice, SELF_CHAT_ID, 'Chiều nay họp lúc 3 giờ nhé 👍'));

    const options = await alice.openOptions();
    await decryptOnPage(options, code);
    await pageDecrypted(options, 'Chiều nay họp lúc 3 giờ nhé 👍');
    await options.screenshot({ ...file('decrypt-options'), fullPage: true });

    const page = await alice.openFile(DECRYPT_PAGE);
    await ref(page, 'private-pem').fill(key.privatePem);
    await decryptOnPage(page, code);
    await pageDecrypted(page, 'Chiều nay họp lúc 3 giờ nhé 👍');
    const picture = await page.screenshot({ ...file('decrypt-page'), fullPage: true });
    expect(picture.length).toBeGreaterThan(1_000);
  });
});
