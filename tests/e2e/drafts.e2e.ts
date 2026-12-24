/** What the user has written in Teams' own box while the extension uses it for a public key. */
import { describe, expect, it } from 'vitest';
import type { EditorElement } from './mock/protocol';
import { barShows, giveKey, goTo } from './support/actions';
import type { LaunchOptions, TeamsUser } from './support/browser';
import { makeKey } from './support/keys';
import { useSession } from './support/session';
import { until } from './support/wait';

const session = useSession();
const aliceKey = makeKey();

/** Teams' box as HTML, without what the editor makes up anew for every list it loads. */
const box = async (user: TeamsUser) =>
  (await user.teamsBox()).replace(/ data-list-item-id="[^"]*"| class="ck-list-marker-bold"/g, '');

describe('a draft in Teams\' own box', () => {
  const text =
    '<p>Chào <strong>Bob</strong>, <i>xem</i> <a href="https://example.com/">trang này</a></p>' +
    '<ul><li>một</li><li><strong>hai</strong></li></ul>';
  const code = '<pre><code class="language-plaintext">npm test\nnpm run build</code></pre><p>hết</p>';

  it.each<[string, LaunchOptions]>([
    ['a code block', {}],
    ['plain text', { codeBlocks: false }],
    ['a late code block', { pasteDelay: 150 }],
  ])('is back with its formatting after a key was shared as %s', async (_name, options) => {
    const { fake } = session;
    const chat = fake.direct('Alice', 'Bob');
    const alice = await session.launchUser('Alice', options);
    await giveKey(alice, aliceKey);
    await goTo(alice, chat, 'no-recipient');
    const draft = options.codeBlocks === false ? text : text + code;
    await alice.page.$eval('[data-tid="ckeditor"]', (element, html) => (element as EditorElement).ckeditorInstance.setData(html), draft);
    const before = await box(alice);
    expect(before).toBe(draft);
    await alice.ui.bar('share-key').click();
    await until('the key arrives', () => fake.texts(chat).length === 1);
    expect(fake.texts(chat)[0]).toMatch(/\nK1\{[^{}]+\}$/);
    await until('the draft is back', async () => (await box(alice)) === before, { details: () => box(alice) });
    await barShows(alice, 'no-recipient');
    // It is the user's text again: Teams keeps it as the draft, and sends it as any other.
    await until('Teams keeps the draft', () => fake.draft(chat, 'Alice').startsWith('Chào Bob'));
    await alice.clickTeamsSend();
    await until('the draft is sent', () => fake.texts(chat).length === 2);
    expect(fake.texts(chat)[1]).toMatch(/^Chào Bob, xem trang này/);
  });
});
