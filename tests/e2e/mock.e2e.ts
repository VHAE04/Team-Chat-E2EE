/** Proves the stand-in for Teams without the extension. */
import { describe, expect, it } from 'vitest';
import type { EditorElement } from './mock/protocol';
import { until } from './support/wait';
import { useSession } from './support/session';

const session = useSession();
const EDITOR = '[data-tid="ckeditor"]';

describe('the stand-in for Teams', () => {
  it('has the documented markup around a real CKEditor that undoes direct DOM edits', async () => {
    const chat = session.fake.direct('Alice', 'Bob');
    const mid = session.fake.post(chat, 'Bob', 'xin chào', { quote: { author: 'Alice', text: 'câu hỏi' }, copilotLayer: true });
    const alice = await session.launchUser('Alice', { extension: false });
    await alice.openChat(chat);
    await alice.composerIn(chat);

    const { page } = alice;
    expect(await page.title()).toBe('Chat | Bob | Microsoft Teams');
    expect(await page.getAttribute('[data-tid="tab-item-com.microsoft.chattabs.chat"]', 'value')).toBe(chat);
    const shapes = [
      '[data-tid="message-pane-body"] [data-tid="message-pane-list-viewport"] [data-tid="message-pane-list-runway"]#chat-pane-list > [data-tid="chat-pane-item"]',
      `.fui-ChatMessage [data-tid="chat-pane-message"][data-mid="${mid}"]#message-body-${mid} > #content-${mid}[data-message-content] > [data-ask-copilot-content]`,
      `#content-${mid} div[role="group"][data-message-object] > [data-tid="quoted-reply-card"]`,
      `#timestamp-${mid}[datetime]`,
      `[data-tid="message-pane-footer"] > [data-tid="chat-pane-compose-message-footer"] > [data-tid="compose-editor-viewport"] > ${EDITOR}[role="textbox"][contenteditable="true"]`,
      `[data-tid="simplified-compose-bottom-toolbar"] div[role="toolbar"][aria-label="Send"] > button[data-tid="newMessageCommands-send"][data-track-thread-id="${chat}"]`,
    ];
    for (const shape of shapes) expect(await page.locator(shape).count(), shape).toBe(1);

    await alice.typeInTeams('chữ gõ thật');
    const during = await page.$eval(`${EDITOR} p`, (p) => {
      p.textContent = 'sửa thẳng';
      return p.textContent;
    });
    expect(during).toBe('sửa thẳng');
    await until('the editor undid the edit', async () => (await page.textContent(EDITOR)) === 'chữ gõ thật');
    expect(await alice.teamsBox()).toBe('<p>chữ gõ thật</p>');
    await page.$eval(EDITOR, (element) => (element as EditorElement).ckeditorInstance.setData('<p>qua API</p>'));
    expect(await page.textContent(EDITOR)).toBe('qua API');
  });

  it('sends with Enter and with the button, keeps line breaks, records drafts, and shows both people the messages', async () => {
    const { fake } = session;
    const chat = fake.direct('Alice', 'Bob');
    const [alice, bob] = await Promise.all([
      session.launchUser('Alice', { extension: false }),
      session.launchUser('Bob', { extension: false }),
    ]);
    await Promise.all([alice.openChat(chat), bob.openChat(chat)]);
    await alice.typeInTeams('dòng một\ndòng <hai>');
    await until('the draft arrives', () => fake.draft(chat, 'Alice') === 'dòng một\ndòng <hai>');
    await alice.page.keyboard.press('Enter');
    await until('the message arrives', () => fake.texts(chat).length === 1);
    expect(fake.texts(chat)).toEqual(['dòng một\ndòng <hai>']);
    expect(await alice.teamsBox()).toBe('');
    await until('the draft is gone', () => fake.draft(chat, 'Alice') === '');
    expect(fake.draftsPosted().some((draft) => draft.text === 'dòng')).toBe(true);

    await bob.typeInTeams('trả lời');
    await bob.clickTeamsSend();
    await until('the answer arrives', () => fake.texts(chat).length === 2);
    const [first = '', second = ''] = fake.mids(chat);
    await bob.page.waitForSelector(`.fui-ChatMessage #content-${first}`);
    await bob.page.waitForSelector('[data-tid="sendMessageCommands-send"]');
    await alice.page.waitForSelector(`.fui-ChatMessage #content-${second}`);
    expect(await alice.page.innerText(`#content-${second}`)).toBe('trả lời');
    expect(await bob.page.innerText(`#content-${first}`)).toBe('dòng một\ndòng <hai>');
    expect((await alice.seenByPage()).some((event) => event.type === 'keydown' && event.text === 'Enter')).toBe(true);
  });

  it("makes Teams' code block of pasted code, shows it with a button to copy it, or makes none", async () => {
    const { fake } = session;
    const chat = fake.direct('Alice', 'Bob');
    const [alice, plain] = await Promise.all([
      session.launchUser('Alice', { extension: false }),
      session.launchUser('Alice', { extension: false, codeBlocks: false }),
    ]);
    const code = 'if (a < b) {\n  "&"\n}';
    const paste = (user: typeof alice) =>
      user.page.$eval(EDITOR, (element, text) => {
        const clipboardData = new DataTransfer();
        clipboardData.setData('text/plain', `trên\n${text}`);
        clipboardData.setData('text/html', `<p>trên</p><pre><code class="language-plaintext">${text.replace('&', '&amp;').replace('<', '&lt;')}</code></pre>`);
        element.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
      }, code);
    await Promise.all([alice.openChat(chat), plain.openChat(chat)]);
    await alice.page.click(EDITOR);
    await paste(alice);
    const block = `${EDITOR} > pre.language-plaintext.skipProofing[itemid^="codeBlockEditor-"][spellcheck="false"] > code`;
    expect(await alice.page.locator(block).count()).toBe(1);
    await alice.clickTeamsSend();
    await until('the message arrives', () => fake.texts(chat).length === 1);
    expect(fake.texts(chat)).toEqual([`trên\n${code}`]);
    const [{ html } = { html: '' }] = fake.messagesPosted();
    expect(html).toMatch(
      /^<p>trên<\/p><p itemtype="http:\/\/schema\.skype\.com\/CodeBlockEditor" id="(codeBlockEditor-[\w-]{36})"><\/p><pre class="language-plaintext" itemid="\1"><code>[^]+<\/code><\/pre>$/,
    );
    const [mid = ''] = fake.mids(chat);
    const content = alice.page.locator(`#content-${mid}`);
    await content.waitFor();
    for (const shape of ['p[itemtype$="/CodeBlockEditor"]:empty', '[data-tid="code-block-editor-deserialized-language"]', 'pre[itemid^="codeBlockEditor-"] > code']) {
      expect(await content.locator(shape).count(), shape).toBe(1);
    }
    expect(await content.innerText()).toMatch(/^trên\s+Plain Text\s+Copy\s+1\s+if \(a < b\)/);
    expect(await alice.copyCode(mid)).toBe(code);

    await plain.page.click(EDITOR);
    await paste(plain);
    expect(await plain.teamsBox()).not.toContain('<pre');
    expect(await plain.page.innerText(EDITOR)).toContain('if (a < b)');
  });

  it('can take in a paste late, two times or both', async () => {
    const { fake } = session;
    const chat = fake.direct('Alice', 'Bob');
    const [late, both] = await Promise.all([
      session.launchUser('Alice', { extension: false, pasteDelay: 300 }),
      session.launchUser('Alice', { extension: false, pasteDelay: 50, pasteTwice: true }),
    ]);
    const paste = async (user: typeof late) => {
      await user.openChat(chat);
      await user.page.click(EDITOR);
      return user.page.$eval(EDITOR, async (element) => {
        const { ckeditorInstance } = element as EditorElement;
        const clipboardData = new DataTransfer();
        clipboardData.setData('text/plain', 'dán');
        element.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
        const start = performance.now();
        const atOnce = ckeditorInstance.getData();
        while (ckeditorInstance.getData() === '') await new Promise((resolve) => setTimeout(resolve, 5));
        return { atOnce, after: performance.now() - start, then: ckeditorInstance.getData() };
      });
    };
    const [one, two] = await Promise.all([paste(late), paste(both)]);
    expect(one).toMatchObject({ atOnce: '', then: '<p>dán</p>' });
    expect(one.after).toBeGreaterThan(250);
    expect(two).toMatchObject({ atOnce: '', then: '<p>dándán</p>' });
  });

  it('can ignore the first clicks on the send button', async () => {
    const { fake } = session;
    const chat = fake.direct('Alice', 'Bob');
    const alice = await session.launchUser('Alice', { extension: false, ignoreClicks: 2 });
    await alice.openChat(chat);
    await alice.typeInTeams('một lần');
    await alice.clickTeamsSend();
    await alice.clickTeamsSend();
    expect(await alice.ignoredClicks()).toBe(2);
    expect(await alice.teamsBox()).toBe('<p>một lần</p>');
    await alice.clickTeamsSend();
    await until('the message arrives', () => fake.texts(chat).length === 1);
    expect(fake.messagesPosted()).toHaveLength(1);
  });

  it('changes chats with their drafts, and the box can lag behind the header', async () => {
    const { fake } = session;
    const bob = fake.direct('Alice', 'Bob');
    const group = fake.group('Nhóm dự án', ['Alice', 'Bob', 'Carol']);
    const alice = await session.launchUser('Alice', { extension: false, switchDelay: 700 });
    await alice.openChat(bob);
    await alice.composerIn(bob);
    await alice.typeInTeams('nháp cho Bob');
    await alice.openChat(group);
    // The header is ahead: the box still belongs to Bob.
    expect(await alice.page.getAttribute('[data-tid$="MessageCommands-send"]', 'data-track-thread-id')).toBe(bob);
    expect(await alice.teamsBox()).toBe('<p>nháp cho Bob</p>');
    await alice.composerIn(group);
    expect(await alice.teamsBox()).toBe('');
    await alice.typeInTeams('chào nhóm');
    await alice.page.keyboard.press('Enter');
    await until('the group message arrives', () => fake.texts(group).length === 1);
    await alice.openChat(bob);
    await alice.composerIn(bob);
    expect(await alice.teamsBox()).toBe('<p>nháp cho Bob</p>');
    expect(fake.texts(bob)).toEqual([]);
    await alice.openChat(fake.notes('Alice'));
    await alice.composerIn('48:notes');
  });

  it('unmounts messages off screen and on demand, shows edits and attached files, and gives a new chat its real id', async () => {
    const { fake } = session;
    const chat = fake.direct('Alice', 'Bob');
    const mids = Array.from({ length: 40 }, (_, i) => fake.post(chat, i % 2 ? 'Alice' : 'Bob', `tin số ${i}`));
    const preview = fake.preview('Alice', 'Dũng');
    const alice = await session.launchUser('Alice', { extension: false });
    const { page } = alice;
    await alice.openChat(chat);
    const [first = '', last = ''] = [mids[0], mids.at(-1)];
    await alice.bubble(first).waitFor({ state: 'detached' });
    const before = await alice.bubble(last).elementHandle();
    await alice.remount();
    await alice.bubble(last).waitFor();
    expect(await before?.evaluate((element) => element.isConnected)).toBe(false);
    await page.$eval('[data-tid="message-pane-list-viewport"]', (viewport) => (viewport.scrollTop = 0));
    await alice.bubble(first).waitFor();
    await alice.bubble(last).waitFor({ state: 'detached' });

    fake.edit(first, 'đã sửa');
    await until('the edit is shown', async () => (await page.innerText(`#content-${first}`)) === 'đã sửa');
    await page.click('[data-tid="newMessageCommands-FilePicker"]');
    expect(await page.locator('[data-tid="file-well"] [role="group"]').count()).toBe(1);
    await page.click('[data-tid="file-chiclet-close"]');
    expect(await page.locator('[data-tid="file-well"]').count()).toBe(0);

    await alice.openChat(preview);
    await alice.typeInTeams('tin đầu tiên');
    await page.keyboard.press('Enter');
    await until('the chat got its id', () => fake.messagesPosted().length === 1);
    const real = fake.direct('Alice', 'Dũng');
    await alice.composerIn(real);
    expect(real).toMatch(/^19:.+_.+@unq\.gbl\.spaces$/);
    expect(fake.texts(real)).toEqual(['tin đầu tiên']);
  });
});
