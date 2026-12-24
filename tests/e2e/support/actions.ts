/** What people do in the scenarios, in terms of the stable data-ref names. */
import type { Locator, Page } from 'playwright-core';
import { expect } from 'vitest';
import type { ConversationRef } from '../../../src/shared/types';
import type { TeamsUser } from './browser';
import { textOf } from './fake-teams';
import type { TestKey } from './keys';
import { until } from './wait';

export type BarState = 'loading' | 'no-identity' | 'no-recipient' | 'off' | 'on' | 'switching' | 'preview' | 'unknown';

export function ref(page: Page, name: string): Locator {
  return page.locator(`[data-ref="${name}"]`);
}

/** Sections of a page may be folded; the tests want all of them. */
export async function unfold(page: Page): Promise<void> {
  await page.$$eval('details', (sections) => sections.forEach((section) => (section.open = true)));
}

export async function importInOptions(page: Page, privatePem: string, publicPem = ''): Promise<void> {
  await unfold(page);
  await ref(page, 'private-pem').fill(privatePem);
  await ref(page, 'public-pem').fill(publicPem);
  await ref(page, 'import').click();
}

/** Pastes something into the part of a page that decrypts, and presses its button. */
export async function decryptOnPage(page: Page, text: string): Promise<void> {
  await unfold(page);
  await ref(page, 'cipher-input').fill(text);
  await ref(page, 'decrypt').click();
}

/** Waits until a page shows exactly this decrypted text, in whatever kind of element, and no error. */
export async function pageDecrypted(page: Page, text: string): Promise<void> {
  const output = ref(page, 'decrypt-output');
  const shown = () => output.evaluate((element) => ('value' in element ? String(element.value) : (element as HTMLElement).innerText));
  await until('the decrypted text is shown', async () => (await output.isVisible()) && (await shown()) === text);
  expect(await shownIn(page, 'decrypt-error')).toBe('');
}

/** Waits until a page says that it could not decrypt, and that nothing decrypted is left on it. */
export async function pageRefuses(page: Page, error: string): Promise<void> {
  await until(`the error ${JSON.stringify(error)} is shown`, async () => (await shownIn(page, 'decrypt-error')).includes(error));
  expect(await shownIn(page, 'decrypt-output')).toBe('');
}

/** What an element of a page says to the user; "" when it is empty, hidden or missing. */
async function shownIn(page: Page, name: string): Promise<string> {
  const [element] = await ref(page, name).all();
  if (!element || !(await element.isVisible())) return '';
  return element.evaluate((node) => ('value' in node ? String(node.value) : (node as HTMLElement).innerText));
}

/** Generates a key in the options page and returns its fingerprint as shown there. */
export async function generateInOptions(user: TeamsUser): Promise<string> {
  const page = await user.openOptions();
  await unfold(page);
  await ref(page, 'bits').selectOption('2048');
  await ref(page, 'generate').click();
  const fingerprint = ref(page, 'identity-fingerprint').filter({ hasText: /[0-9A-F]{4}/ });
  await fingerprint.waitFor({ timeout: 20_000 });
  const shown = (await fingerprint.innerText()).trim();
  await page.close();
  await user.page.bringToFront();
  return shown;
}

/** Prepares a user without going through the pages: their own key, and one protected or prepared chat. */
export async function giveKey(user: TeamsUser, key: TestKey): Promise<void> {
  await user.rpc('identity.import', { privatePem: key.privatePem, publicPem: key.publicPem });
}

export async function setUpChat(
  user: TeamsUser,
  conversation: ConversationRef,
  keys: readonly TestKey[],
  enabled = true,
): Promise<void> {
  if (keys.length > 0) {
    const text = keys.map((key) => key.publicPem).join('\n');
    await user.rpc('conversation.saveKeys', { conversation, text, mode: 'replace' });
  }
  await user.rpc('conversation.setEnabled', { conversation, enabled });
}

export async function barShows(user: TeamsUser, state: BarState, timeout?: number): Promise<void> {
  await user.ui.bar('bar').waitAttribute('data-state', state, timeout);
}

/** Opens a chat and waits until page and bar have both settled on it. */
export async function goTo(user: TeamsUser, chat: string, state: BarState): Promise<void> {
  await user.openChat(chat);
  await user.composerIn(chat);
  await barShows(user, state);
}

export async function turnOn(user: TeamsUser): Promise<void> {
  await barShows(user, 'off');
  await user.ui.bar('toggle').click();
  await barShows(user, 'on');
  await user.ui.bar('toggle').waitAttribute('aria-checked', 'true');
}

/** Types in the encrypted input and sends with Enter; returns once the input is empty again. */
export async function sendSecure(user: TeamsUser, text: string): Promise<void> {
  const input = user.ui.bar('secure-input');
  await input.type(text);
  await input.waitValue(text);
  await user.page.keyboard.press('Enter');
  await input.waitValue('', 15_000);
}

/** Waits until the user sees an encrypted message in a green frame with exactly this text in it. */
export async function reads(user: TeamsUser, mid: string, text: string): Promise<void> {
  await user.frame(mid, 'ok');
  await user.ui.message(mid, 'message-text').waitText(text);
}

/** What the code block of a message holds; "" when it has none. */
export function codeOf(html: string): string {
  return textOf(/<pre[^>]*><code>([^<]*)<\/code><\/pre>/.exec(html)?.[1] ?? '');
}

/** Encrypts in the background for the keys of a chat, without sending anything. */
export async function encrypt(user: TeamsUser, conversationId: string, text: string): Promise<string> {
  return (await user.rpc('message.encrypt', { conversationId, text })).wire;
}

export async function decrypt(user: TeamsUser, wire: string): Promise<string> {
  return (await user.rpc('message.decrypt', { wire })).text;
}
