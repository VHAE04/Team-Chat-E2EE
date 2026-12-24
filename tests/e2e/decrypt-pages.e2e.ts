/**
 * Opening a message outside of Teams: in the options page, and in the page that needs no extension.
 * What is pasted there is what Teams' button copies, or whatever else a person takes out of a chat.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import type { Page } from 'playwright-core';
import { afterEach, describe, expect, it } from 'vitest';
import { describeError } from '../../src/shared/errors';
import {
  codeOf, decryptOnPage, giveKey, goTo, pageDecrypted, pageRefuses, ref, sendSecure, setUpChat, unfold,
} from './support/actions';
import type { TeamsUser } from './support/browser';
import { makeKey, type TestKey } from './support/keys';
import { oldMessage } from './support/legacy';
import { DECRYPT_PAGE } from './support/paths';
import { useSession } from './support/session';
import { until } from './support/wait';

const session = useSession();
const [aliceKey, bobKey, strangerKey] = [makeKey(), makeKey(), makeKey()];
const TEXT = 'Mật khẩu wifi:\n"cà phê <b>sữa</b> & đá" 🎉';

let folder = '';
afterEach(async () => {
  if (folder) await rm(folder, { recursive: true, force: true });
  folder = '';
});

async function inFolder(name: string, content: string): Promise<string> {
  folder ||= await mkdtemp(join(tmpdir(), 'tce-decrypt-'));
  const path = join(folder, name);
  await writeFile(path, content);
  return path;
}

/** Alice sends Bob a message; Bob, at a computer without the extension, copies it with Teams' button. */
async function copiedByBob(): Promise<{ bob: TeamsUser; mid: string; copied: string }> {
  const { fake } = session;
  const chat = fake.direct('Alice', 'Bob');
  const [alice, bob] = await Promise.all([session.launchUser('Alice'), session.launchUser('Bob', { extension: false })]);
  await giveKey(alice, aliceKey);
  await setUpChat(alice, { id: chat, title: 'Bob' }, [bobKey]);
  await Promise.all([goTo(alice, chat, 'on'), bob.openChat(chat)]);
  await sendSecure(alice, TEXT);
  await until('the message arrives', () => fake.mids(chat).length === 1);
  const [mid = ''] = fake.mids(chat);
  const copied = await bob.copyCode(mid);
  expect(copied).toBe(codeOf(fake.messagesPosted()[0]?.html ?? ''));
  return { bob, mid, copied };
}

/** Everything a person may have on the clipboard, for the same message. */
async function clippings(bob: TeamsUser, mid: string, copied: string): Promise<Record<string, string>> {
  return {
    'the code': copied,
    'the code with a line number': `1 ${copied}\n`,
    'the whole bubble': await bob.bubble(mid).innerText(),
    'a message of version 1.0.x': oldMessage(TEXT, [aliceKey, bobKey]),
  };
}

const damaged = (code: string): string => {
  const at = code.length - 12;
  return code.slice(0, at) + (code[at] === 'A' ? 'B' : 'A') + code.slice(at + 1);
};

async function useKey(page: Page, key: TestKey): Promise<void> {
  await ref(page, 'private-pem').fill(key.privatePem);
}

describe('the options page', () => {
  it('opens what was copied out of Teams, and says why it cannot', async () => {
    const { bob, mid, copied } = await copiedByBob();
    const elsewhere = await session.launchUser('Bob');
    const page = await elsewhere.openOptions();
    await decryptOnPage(page, copied);
    await pageRefuses(page, describeError('NO_IDENTITY'));

    await giveKey(elsewhere, bobKey);
    await page.bringToFront();
    for (const text of Object.values(await clippings(bob, mid, copied))) {
      await decryptOnPage(page, text);
      await pageDecrypted(page, TEXT);
      // A failure must not leave the text of the message before on the page.
      await decryptOnPage(page, damaged(copied));
      await pageRefuses(page, describeError('CORRUPT'));
    }
    await decryptOnPage(page, oldMessage('cho người khác', [strangerKey]));
    await pageRefuses(page, describeError('NOT_FOR_ME'));
  });

  it('has a switch for the code block, which Teams follows without F5', async () => {
    const { fake } = session;
    const chat = fake.direct('Alice', 'Bob');
    const alice = await session.launchUser('Alice');
    await giveKey(alice, aliceKey);
    await setUpChat(alice, { id: chat, title: 'Bob' }, [bobKey]);
    await goTo(alice, chat, 'on');
    const page = await alice.openOptions();
    await unfold(page);
    for (const [index, codeBlock] of [false, true].entries()) {
      await page.bringToFront();
      await ref(page, 'code-block').click();
      await until('the choice is stored', async () => (await alice.rpc('state.get', {})).preferences.codeBlock === codeBlock);
      await alice.page.bringToFront();
      await sendSecure(alice, `tin ${index}`);
      await until('the message arrives', () => fake.mids(chat).length === index + 1);
      expect(codeOf(fake.messagesPosted().at(-1)?.html ?? '') !== '').toBe(codeBlock);
    }
  });
});

describe('the stand-alone page', () => {
  it('opens a message with a pasted key or a key file, in a browser without the extension', async () => {
    const { bob, mid, copied } = await copiedByBob();
    const page = await bob.openFile(DECRYPT_PAGE);
    const requests: string[] = [];
    page.on('request', (request) => requests.push(request.url()));
    await useKey(page, bobKey);
    for (const text of Object.values(await clippings(bob, mid, copied))) {
      await decryptOnPage(page, text);
      await pageDecrypted(page, TEXT);
      await decryptOnPage(page, damaged(copied));
      await pageRefuses(page, describeError('CORRUPT'));
    }

    await page.reload();
    expect(await ref(page, 'private-pem').inputValue(), 'the key is not kept').toBe('');
    await ref(page, 'private-file').setInputFiles(await inFolder('private.pem', bobKey.privatePem));
    await decryptOnPage(page, copied);
    await pageDecrypted(page, TEXT);
    expect(requests.filter((url) => !url.startsWith('file:') && !/^(data|blob):/.test(url)), 'requests of the page').toEqual([]);
    expect(await page.evaluate(() => localStorage.length + sessionStorage.length + document.cookie.length)).toBe(0);
  });

  it('says what is wrong with the key or the text', async () => {
    const reader = await session.launchUser('Bob', { extension: false });
    const page = await reader.openFile(DECRYPT_PAGE);
    const message = oldMessage(TEXT, [bobKey]);
    const cases = [
      [strangerKey.privatePem, message],
      [bobKey.publicPem, message],
      ['không phải khoá', message],
      [bobKey.privatePem, damaged(message)],
      [bobKey.privatePem, 'chữ thường, không có gì để giải mã'],
      ['', message],
    ] as const;
    for (const [pem, text] of cases) {
      await ref(page, 'private-pem').fill(bobKey.privatePem);
      await decryptOnPage(page, message);
      await pageDecrypted(page, TEXT);
      await ref(page, 'private-pem').fill(pem);
      await decryptOnPage(page, text);
      // The page has its own words for some of these; it must have some, and not keep the old text.
      await until('an error is shown', async () => (await ref(page, 'decrypt-error').innerText()).trim() !== '');
      await pageRefuses(page, '');
    }
  });

  it('can be saved from the options page and works on its own', async () => {
    const alice = await session.launchUser('Alice');
    const options = await alice.openOptions();
    await unfold(options);
    const [download] = await Promise.all([options.waitForEvent('download'), ref(options, 'download-page').click()]);
    const path = await inFolder('trang.html', '');
    expect(basename(download.suggestedFilename())).toMatch(/\.html$/);
    await download.saveAs(path);

    const reader = await session.launchUser('Bob', { extension: false });
    const page = await reader.openFile(path);
    await useKey(page, bobKey);
    await decryptOnPage(page, oldMessage(TEXT, [bobKey]));
    await pageDecrypted(page, TEXT);
  });
});
