import { expect, it } from 'vitest';
import { join } from 'node:path';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { MARKER } from '../../src/shared/constants';
import { barShows, giveKey, goTo, reads, ref, sendSecure, setUpChat } from './support/actions';
import { makeKey } from './support/keys';
import { DIST } from './support/paths';
import { useSession } from './support/session';
import { until } from './support/wait';

const session = useSession();
const origin = 'https://teams.live.com';

it('on teams.live.com: marker and code block apart, copied without the extension, decrypted on two other pages', async () => {
  const { fake } = session;
  const chat = fake.personal('Alice', 'Bob');
  expect(chat).toMatch(/^19:uni01_[0-9a-f]{32}@thread\.v2$/);
  const [aliceKey, bobKey] = [makeKey(), makeKey()];
  const [alice, bob, phone] = await Promise.all([
    session.launchUser('Alice', { origin }),
    session.launchUser('Bob', { origin }),
    session.launchUser('Bob', { origin, extension: false }),
  ]);
  await Promise.all([giveKey(alice, aliceKey), giveKey(bob, bobKey)]);
  await setUpChat(alice, { id: chat, title: 'Bob' }, [bobKey]);
  await goTo(alice, chat, 'on');
  const text = 'Mật khẩu wifi là Hoa-Mai-2027 🌸\ndòng thứ hai';
  await sendSecure(alice, text);
  await until('the message arrives', () => fake.mids(chat).length === 1);

  // What Teams got: a paragraph with the marker, then the code block with nothing but the code.
  const [post] = fake.messagesPosted();
  const html = JSON.stringify(post);
  expect(html).not.toContain('Hoa-Mai');
  expect(html).toMatch(/<pre class=\\"language-plaintext\\"[^>]*><code>E1\{[A-Za-z0-9+\/=]+\}<\/code><\/pre>/);

  // Bob with the extension.
  const mid = fake.mids(chat)[0] ?? '';
  await bob.openChat(chat);
  await reads(bob, mid, text);
  const shown = await bob.bubble(mid).innerText();
  for (const trace of [MARKER, 'E1{', 'Copy', 'Plain']) expect(shown).not.toContain(trace);
  await barShows(bob, 'no-recipient');

  // Bob somewhere without it: Teams' own button copies the encrypted text only.
  await phone.openChat(chat);
  expect(await phone.bubble(mid).innerText()).toContain(MARKER);
  await phone.page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
  await phone.bubble(mid).hover();
  await phone.bubble(mid).getByRole('button', { name: /copy/i }).first().click();
  let copied = '';
  await until('the clipboard holds the code', async () => (copied = await phone.page.evaluate(() => navigator.clipboard.readText())).startsWith('E1{'));
  expect(copied).toMatch(/^E1\{[A-Za-z0-9+/=]+\}$/);

  // The stand-alone page, opened as a file, with the private key.
  const dir = mkdtempSync(join(tmpdir(), 'tce-req-'));
  try {
    const keyFile = join(dir, 'private.pem');
    writeFileSync(keyFile, bobKey.privatePem.replace(/(-----[A-Z ]+-----)/g, '$1\n$1'));
    const page = await phone.page.context().newPage();
    const requests: string[] = [];
    page.on('request', (request) => requests.push(request.url()));
    await page.goto(`file://${join(DIST, 'giai-ma.html')}`);
    await ref(page, 'cipher-input').fill(copied);
    await ref(page, 'private-file').setInputFiles(keyFile);
    await ref(page, 'decrypt').click();
    await ref(page, 'decrypt-output').filter({ hasText: 'Hoa-Mai-2027' }).waitFor();
    expect((await ref(page, 'decrypt-output').innerText()).trim()).toBe(text);
    expect(requests.filter((url) => !url.startsWith('file:'))).toEqual([]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  // The options page of the extension, with the key it has.
  const options = await bob.openOptions();
  await ref(options, 'cipher-input').fill(`Alice 14:02\n${copied}\nCopy`);
  await ref(options, 'decrypt').click();
  await ref(options, 'decrypt-output').filter({ hasText: 'Hoa-Mai-2027' }).waitFor();
  expect((await ref(options, 'decrypt-output').innerText()).trim()).toBe(text);
});
