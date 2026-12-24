/** Proves the helpers on a tiny extension of their own, so a red scenario means the product, not the helpers. */
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { until } from './support/wait';
import { useSession } from './support/session';

const session = useSession();
const extension = fileURLToPath(new URL('fixtures/probe-extension', import.meta.url));

describe('the test helpers', () => {
  it('load an extension without a window, open its pages and talk to its background', async () => {
    const alice = await session.launchUser('Alice', { extension });
    expect(await alice.page.getAttribute('html', 'data-main-world')).toBe('loading');
    const options = await alice.openOptions();
    expect(await options.textContent('[data-ref="status"]')).toBe('options');
    expect(await alice.rpc('state.get', {})).toEqual({ identity: null, conversations: [], preferences: { codeBlock: true } });
    await expect(alice.rpc('identity.listOld', {})).rejects.toThrow('FORBIDDEN');
  });

  it('find, click, type and read inside closed shadow roots with real input', async () => {
    const { fake } = session;
    const chat = fake.direct('Alice', 'Bob');
    const [first, second] = [fake.post(chat, 'Bob', 'một'), fake.post(chat, 'Alice', 'hai')];
    const alice = await session.launchUser('Alice', { extension });
    await alice.openChat(chat);
    const { ui } = alice;

    const toggle = ui.bar('toggle');
    expect(await toggle.attribute('aria-checked')).toBe('false');
    await toggle.click();
    await toggle.waitAttribute('aria-checked', 'true');

    const input = ui.bar('secure-input');
    await input.type('Tiếng Việt 🔒\ndòng hai');
    await input.waitValue('Tiếng Việt 🔒\ndòng hai');
    expect((await alice.seenByPage()).some((event) => event.target === 'TCE-BAR')).toBe(true);

    await alice.frame(first, 'ok');
    await alice.frame(second, 'ok');
    expect(await ui.message(first, 'message-text').text()).toBe(`closed ${first}`);
    expect(await ui.message(second, 'message-text').text()).toBe(`closed ${second}`);
    expect(await alice.pageContent()).not.toContain(`closed ${first}`);
    expect(await ui.dump()).toContain('<textarea data-ref="secure-input">');
  });

  it('do not click what is hidden or covered, and say what they waited for', async () => {
    const alice = await session.launchUser('Alice', { extension });
    const { ui } = alice;
    await ui.bar('toggle').waitVisible();
    expect(await ui.bar('secure-error').exists()).toBe(true);
    expect(await ui.bar('secure-error').visible()).toBe(false);
    expect(await ui.bar('nothing').visible()).toBe(false);
    await expect(ui.bar('secure-send').click(200)).rejects.toThrow('secure-send in <tce-bar> can be clicked');
    await expect(until('never', () => false, { timeout: 50 })).rejects.toThrow('waiting until never');
  });

  it('collect errors of the page', async () => {
    const alice = await session.launchUser('Alice', { extension: false });
    await alice.page.evaluate(() => {
      console.error('told');
      setTimeout(() => {
        throw new Error('thrown');
      });
    });
    const problems: string[] = [];
    await until('both errors are known', () => problems.push(...alice.takeProblems()) >= 2);
    expect(problems.join('\n')).toMatch(/console: told[\s\S]*uncaught: thrown/);
  });
});
