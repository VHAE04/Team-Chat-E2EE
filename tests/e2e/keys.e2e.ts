import { createHash, createPublicKey } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Page } from 'playwright-core';
import { afterEach, describe, expect, it } from 'vitest';
import { SELF_CHAT_ID } from '../../src/shared/constants';
import { describeError } from '../../src/shared/errors';
import { formatFingerprint, shortFingerprint } from '../../src/shared/fingerprint';
import { barShows, decrypt, encrypt, generateInOptions, giveKey, goTo, importInOptions, reads, ref, setUpChat } from './support/actions';
import { doubled, makeKey } from './support/keys';
import { useSession } from './support/session';

const session = useSession();

describe('the user\'s own key', () => {
  it('is generated in the options page, and its public half can be downloaded', async () => {
    const alice = await session.launchUser('Alice');
    const options = await alice.openOptions();
    await ref(options, 'identity-empty').waitFor();
    const shown = await generateInOptions(alice);
    const { identity } = await alice.rpc('state.get', {});
    expect(identity).toMatchObject({ bits: 2048, origin: 'generated' });
    expect(shown).toContain(formatFingerprint(identity?.fingerprint ?? ''));

    // The page that was already open follows the change.
    await ref(options, 'identity-empty').waitFor({ state: 'hidden' });
    const [download] = await Promise.all([options.waitForEvent('download'), ref(options, 'download-public').click()]);
    const der = createPublicKey(await readFile(await download.path(), 'utf8')).export({ type: 'spki', format: 'der' });
    expect(createHash('sha256').update(der).digest('hex')).toBe(identity?.fingerprint);
  });

  it('is imported from a pair whose BEGIN and END lines are doubled', async () => {
    const key = makeKey();
    expect(doubled(key.privatePem).match(/BEGIN PRIVATE KEY/g)).toHaveLength(2);
    const alice = await session.launchUser('Alice');
    const options = await alice.openOptions();
    await importInOptions(options, doubled(key.privatePem), doubled(key.publicPem));
    await ref(options, 'identity-fingerprint').filter({ hasText: key.shown }).waitFor();
    const { identity } = await alice.rpc('state.get', {});
    expect(identity).toMatchObject({ fingerprint: key.fingerprint, origin: 'imported' });
  });

  it('is refused when the two halves are no pair, or the wrong half is given', async () => {
    const [mine, other] = [makeKey(), makeKey()];
    const alice = await session.launchUser('Alice');
    const options = await alice.openOptions();
    const status = ref(options, 'status');
    await importInOptions(options, mine.privatePem, other.publicPem);
    await status.filter({ hasText: describeError('KEY_MISMATCH') }).waitFor();
    await importInOptions(options, mine.publicPem);
    await status.filter({ hasText: describeError('PUBLIC_KEY_GIVEN') }).waitFor();
    expect((await alice.rpc('state.get', {})).identity).toBeNull();
  });

  it('stays usable for old messages after a new one took its place, until it is deleted', async () => {
    const [before, after] = [makeKey(), makeKey()];
    const alice = await session.launchUser('Alice');
    await giveKey(alice, before);
    await setUpChat(alice, { id: SELF_CHAT_ID, title: 'Alice' }, []);
    const wire = await encrypt(alice, SELF_CHAT_ID, 'tin từ khoá cũ');

    const options = await alice.openOptions();
    await importInOptions(options, after.privatePem, after.publicPem);
    await ref(options, 'identity-fingerprint').filter({ hasText: after.shown }).waitFor();
    await ref(options, 'old-keys').filter({ hasText: shortFingerprint(before.fingerprint) }).waitFor();
    expect(await decrypt(alice, wire)).toBe('tin từ khoá cũ');

    // The first click only says what is lost.
    await ref(options, 'delete-old').click();
    expect(await decrypt(alice, wire)).toBe('tin từ khoá cũ');
    await ref(options, 'delete-old').click();
    await ref(options, 'delete-old').waitFor({ state: 'hidden' });
    await expect(decrypt(alice, wire)).rejects.toThrow('NOT_FOR_ME');
    expect((await alice.rpc('state.get', {})).identity?.fingerprint).toBe(after.fingerprint);
  });
});

describe('backup and restore', () => {
  let folder = '';
  afterEach(async () => {
    if (folder) await rm(folder, { recursive: true, force: true });
    folder = '';
  });

  /** Clicks a button that starts a download, and keeps the file under the name the browser gives it. */
  async function save(page: Page, button: string): Promise<{ name: string; path: string; fingerprint: string }> {
    folder ||= await mkdtemp(join(tmpdir(), 'tce-backup-'));
    const [download] = await Promise.all([page.waitForEvent('download'), ref(page, button).click()]);
    const name = download.suggestedFilename();
    const path = join(folder, name);
    await download.saveAs(path);
    const der = createPublicKey(await readFile(path, 'utf8')).export({ type: 'spki', format: 'der' });
    return { name, path, fingerprint: createHash('sha256').update(der).digest('hex') };
  }

  async function importFile(page: Page, path: string): Promise<void> {
    await ref(page, 'private-file').setInputFiles(path);
    await ref(page, 'status').filter({ hasText: 'Đã đọc file' }).waitFor();
    await ref(page, 'import').click();
    await ref(page, 'status').filter({ hasText: 'Đã nhập khoá' }).waitFor();
  }

  it('brings back old and new messages in a new browser', async () => {
    const { fake } = session;
    const [before, after] = [makeKey(), makeKey()];
    const notes = fake.notes('Alice');
    const alice = await session.launchUser('Alice');
    await giveKey(alice, before);
    await setUpChat(alice, { id: notes, title: 'Alice' }, []);
    const oldMid = fake.postWire(notes, 'Alice', await encrypt(alice, notes, 'tin từ khoá cũ'));
    await giveKey(alice, after);
    const newMid = fake.postWire(notes, 'Alice', await encrypt(alice, notes, 'tin từ khoá mới'));

    const options = await alice.openOptions();
    const downloads: string[] = [];
    options.on('download', (download) => downloads.push(download.suggestedFilename()));
    const warning = options.getByText('đừng gửi cho bất kỳ ai');
    // The warning for the old key counts neither for deleting it nor for the current key.
    await ref(options, 'backup-old').click();
    await warning.waitFor();
    await ref(options, 'delete-old').click();
    await warning.waitFor({ state: 'hidden' });
    await ref(options, 'backup-old').click();
    await warning.waitFor();
    await ref(options, 'download-private').click();
    await ref(options, 'download-private').filter({ hasText: 'Tôi hiểu' }).waitFor();
    expect(await ref(options, 'backup-old').innerText()).toBe('Sao lưu');
    expect(await alice.rpc('identity.listOld', {})).toHaveLength(1);
    expect(downloads).toEqual([]);

    const current = await save(options, 'download-private');
    await ref(options, 'status').filter({ hasText: 'Đã tải private.pem' }).waitFor();
    await ref(options, 'backup-old').click();
    await warning.waitFor();
    const old = await save(options, 'backup-old');
    expect(current).toMatchObject({ name: 'private.pem', fingerprint: after.fingerprint });
    expect(old).toMatchObject({
      name: `private-cu-${before.fingerprint.slice(0, 8)}.pem`,
      fingerprint: before.fingerprint,
    });
    expect(downloads).toEqual([current.name, old.name]);
    await alice.close();

    const again = await session.launchUser('Alice');
    await goTo(again, notes, 'no-identity');
    await Promise.all([again.frame(oldMid, 'error'), again.frame(newMid, 'error')]);
    const page = await again.openOptions();
    await importFile(page, old.path);
    await reads(again, oldMid, 'tin từ khoá cũ');
    await again.ui.message(newMid, 'message-error').waitText(describeError('NOT_FOR_ME'));
    await importFile(page, current.path);
    await Promise.all([reads(again, newMid, 'tin từ khoá mới'), reads(again, oldMid, 'tin từ khoá cũ')]);

    // The one imported last is the one in use, as it was before.
    await ref(page, 'identity-fingerprint').filter({ hasText: after.shown }).waitFor();
    await ref(page, 'old-key-list').filter({ hasText: before.shown }).waitFor();
    await barShows(again, 'off');
  });
});
