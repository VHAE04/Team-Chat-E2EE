/**
 * Ways for plain text to get out, and for the page to see it, that only a real browser can show:
 * real input events, an input method, dragging, custom elements, and a reload of the extension.
 */
import type { Page } from 'playwright-core';
import { describe, expect, it } from 'vitest';
import { MARKER } from '../../src/shared/constants';
import { describeError } from '../../src/shared/errors';
import { barShows, decrypt, encrypt, giveKey, goTo, reads, sendSecure, setUpChat, turnOn } from './support/actions';
import type { TeamsUser } from './support/browser';
import { makeKey } from './support/keys';
import { useSession } from './support/session';
import { until } from './support/wait';

const session = useSession();
const EDITOR = '[data-tid="ckeditor"]';
const SEND = '[data-tid$="MessageCommands-send"]';

/** What the tests leave on window for the page's side. */
interface PageSide {
  edit: { getData(): string; setData(html: string): void; editing: { view: { focus(): void } } };
  log: string[];
}

/** Part of the DevTools protocol, whose types playwright-core does not export. */
interface DragData {
  items: { mimeType: string; data: string }[];
  dragOperationsMask: number;
}

interface Start {
  alice: TeamsUser;
  page: Page;
  bob: string;
  carol: string;
}

/** Alice with a key; the chat with Bob is protected or only prepared, the one with Carol never is. */
async function start(enabled = true): Promise<Start> {
  const [bob, carol] = [session.fake.direct('Alice', 'Bob'), session.fake.direct('Alice', 'Carol')];
  const alice = await session.launchUser('Alice');
  await giveKey(alice, makeKey());
  await setUpChat(alice, { id: bob, title: 'Bob' }, [makeKey()], enabled);
  return { alice, page: alice.page, bob, carol };
}

const toastText = (alice: TeamsUser) => alice.ui.get('tce-toast', 'toast-text');
const pageLog = (page: Page) => page.evaluate(() => (window as unknown as PageSide).log);
/** Events are delivered in order: once this has come back, the ones before it have been handled. */
const settle = (page: Page) => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve))));

/** Opens Teams' box for editing in the first message: a real CKEditor with a Done button beside it. */
async function openEditBox(page: Page, autofocus: boolean): Promise<void> {
  await page.evaluate(
    async ([main, focus]) => {
      type Editor = PageSide['edit'] & { constructor: { create(source: Element, config: object): Promise<Editor> }; config: { get(name: string): unknown } };
      const { ckeditorInstance } = document.querySelector(main) as unknown as { ckeditorInstance: Editor };
      document.querySelector('#edit-box')?.remove();
      const box = document.createElement('div');
      box.id = 'edit-box';
      const source = document.createElement('div');
      const done = document.createElement('button');
      done.textContent = 'Done';
      box.append(source, done);
      document.querySelector('[data-tid="chat-pane-message"]')?.append(box);
      const editor = await ckeditorInstance.constructor.create(source, {
        licenseKey: 'GPL',
        plugins: ckeditorInstance.config.get('plugins'),
        toolbar: [],
      });
      editor.setData('<p>nguyên văn</p>');
      (window as unknown as PageSide).edit = editor;
      done.addEventListener('click', () => {
        void fetch('/api/edit', { method: 'POST', body: editor.getData() });
        box.remove();
      });
      if (focus) editor.editing.view.focus();
    },
    [`[data-tid="chat-pane-compose-message-footer"] ${EDITOR}`, autofocus] as const,
  );
}

/** Text of the edit box as Teams would save it. */
const edited = (page: Page) => page.evaluate(() => (window as unknown as PageSide).edit.getData());

async function middleOf(page: Page, selector: string): Promise<{ x: number; y: number }> {
  const box = await page.locator(selector).boundingBox();
  if (!box) throw new Error(`${selector} is not on screen`);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up();
}

/**
 * Starts to drag what is selected at a point and returns the text the browser drags. Playwright's
 * own mouse only knows of a drag when the page is told of it, which is what must not happen here.
 */
async function startDrag(page: Page, { x, y }: { x: number; y: number }): Promise<string> {
  const cdp = await page.context().newCDPSession(page);
  let data: DragData | undefined;
  cdp.once('Input.dragIntercepted', (event) => (data = event.data));
  await cdp.send('Input.setInterceptDrags', { enabled: true });
  const mouse = (type: 'mousePressed' | 'mouseMoved', dy = 0) =>
    cdp.send('Input.dispatchMouseEvent', { type, x, y: y - dy, button: 'left', buttons: 1, clickCount: 1 });
  await mouse('mousePressed');
  for (const dy of [5, 20, 60]) await mouse('mouseMoved', dy);
  const dragged = await until('the browser starts a drag', () => data);
  // Let go of it over the title of the page, where nothing happens; until then there is no mouse.
  for (const type of ['dragEnter', 'dragOver', 'drop'] as const) {
    await cdp.send('Input.dispatchDragEvent', { type, x: 400, y: 20, data: dragged });
  }
  await cdp.send('Input.setInterceptDrags', { enabled: false });
  await cdp.detach();
  return dragged.items.find((item) => item.mimeType === 'text/plain')?.data ?? '';
}

describe('changing a sent message', () => {
  it('works as before in an open chat, and changes nothing in a protected one', async () => {
    const { fake } = session;
    const { alice, page, bob } = await start(false);
    fake.post(bob, 'Alice', 'tin cũ');
    await goTo(alice, bob, 'off');
    const cdp = await page.context().newCDPSession(page);
    // Something to paste and to drag, in a field of the page.
    await page.evaluate(() => {
      const field = document.createElement('input');
      field.id = 'field';
      field.value = 'bí mật '.repeat(20);
      document.querySelector('nav')?.append(field);
    });
    const box = `#edit-box [role="textbox"]`;
    const ways: Record<string, () => Promise<void>> = {
      typing: () => page.keyboard.type('mat khau'),
      'an input method': async () => {
        for (const text of ['m', 'mậ', 'mật']) {
          await cdp.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
        }
        await cdp.send('Input.insertText', { text: 'mật' });
      },
      cutting: async () => {
        await page.keyboard.press('Control+A');
        await page.keyboard.press('Control+X');
      },
      pasting: () => page.keyboard.press('Control+V'),
      dropping: async () => {
        await page.locator('#field').selectText();
        await drag(page, await middleOf(page, '#field'), await middleOf(page, box));
      },
    };
    const copyField = async () => {
      await page.locator('#field').selectText();
      await page.keyboard.press('Control+C');
    };
    const original = '<p>nguyên văn</p>';

    for (const [name, change] of Object.entries(ways)) {
      await copyField();
      await openEditBox(page, true);
      await page.click(box);
      await change();
      await until(`${name} changes the text in an open chat`, async () => (await edited(page)) !== original);
    }
    expect(await toastText(alice).exists()).toBe(false);

    // The box has the focus already when encryption is turned on from elsewhere.
    for (const [name, change] of Object.entries(ways)) {
      await alice.rpc('conversation.setEnabled', { conversation: { id: bob, title: 'Bob' }, enabled: false });
      await barShows(alice, 'off');
      await copyField();
      await openEditBox(page, true);
      await page.click(box);
      await alice.rpc('conversation.setEnabled', { conversation: { id: bob, title: 'Bob' }, enabled: true });
      await barShows(alice, 'on');
      expect(await page.evaluate(() => document.activeElement?.closest('#edit-box') !== null), name).toBe(true);
      await change();
      await settle(page);
      expect(await edited(page), `${name}, focused before`).toBe(original);
    }

    // The box is opened while encryption is on.
    for (const [name, change] of Object.entries(ways)) {
      await copyField();
      await openEditBox(page, true);
      await change();
      await page.click(box);
      await change();
      await settle(page);
      expect(await edited(page), `${name}, opened later`).toBe(original);
    }
    await toastText(alice).waitText('Đã chặn: sửa tin ở đây');
    await page.click('#edit-box button');
    await page.waitForSelector('#edit-box', { state: 'detached' });
    await until('the unchanged text is saved', () => fake.traffic.some((entry) => entry.startsWith('/api/edit')));
    expect(fake.traffic.filter((entry) => entry.startsWith('/api/edit'))).toEqual([`/api/edit ${original}`]);
  });
});

describe('what the page sees of our input', () => {
  it('is nothing: no text event and no drag, while its own fields and shortcuts work', async () => {
    const { fake } = session;
    const { alice, page, bob } = await start();
    await goTo(alice, bob, 'on');
    await page.evaluate(() => {
      const side = window as unknown as PageSide;
      side.log = [];
      const app = document.getElementById('app') as HTMLElement;
      for (const target of [window, document, app]) {
        for (const type of ['textInput', 'dragstart']) {
          target.addEventListener(type, (event) => {
            const text = event instanceof DragEvent ? event.dataTransfer?.getData('text/plain') : (event as InputEvent).data;
            side.log.push(`${type} ${text}`);
          }, true);
        }
      }
      window.addEventListener('mousedown', (event) => (side.log[0] = `${event.clientX} ${event.clientY}`), true);
      window.addEventListener('keydown', (event) => {
        if (event.ctrlKey && event.key === 'e') side.log.push('shortcut');
      });
      const field = document.createElement('input');
      field.id = 'field';
      document.querySelector('nav')?.append(field);
    });

    const input = alice.ui.bar('secure-input');
    // Long enough for the middle of the box to be on it.
    const text = 'mật khẩu của tôi '.repeat(20).trim();
    await input.type(text);
    await input.waitValue(text);
    await page.keyboard.press('Control+e');
    // The box has grown with the text: this click says where its middle is now.
    await input.click();
    await page.keyboard.press('Control+A');
    const [x = 0, y = 0] = ((await pageLog(page))[0] ?? '').split(' ').map(Number);
    expect(await startDrag(page, { x, y })).toBe(text);
    expect((await pageLog(page)).slice(1)).toEqual([]);
    expect((await alice.seenByPage()).filter((event) => event.target.startsWith('TCE-'))).toEqual([]);

    await page.click('#field');
    await page.keyboard.type('a');
    await page.keyboard.press('Control+e');
    await page.$eval('#field', (field) => ((field as HTMLInputElement).value = 'kéo chữ này đi nơi khác'));
    await page.locator('#field').selectText();
    expect(await startDrag(page, await middleOf(page, '#field'))).toBe('kéo chữ này đi nơi khác');
    // Once for window, document and the element React listens on.
    const thrice = (entry: string) => [entry, entry, entry];
    expect((await pageLog(page)).slice(1)).toEqual([
      ...thrice('textInput a'), 'shortcut', ...thrice('dragstart kéo chữ này đi nơi khác'),
    ]);
    await input.click();
    await page.keyboard.press('Enter');
    await until('the message arrives', () => fake.texts(bob).length === 1);
    expect(await decrypt(alice, fake.texts(bob)[0] ?? '')).toBe(text);
  });

  it('does not grow when a script claims the names of our elements', async () => {
    const { fake } = session;
    const { alice, page, bob } = await start();
    const claimed = await page.evaluate(() => {
      const side = window as unknown as PageSide & { internals: ElementInternals[] };
      side.internals = [];
      return ['tce-bar', 'tce-message', 'tce-toast'].filter((name) => {
        try {
          customElements.define(name, class extends HTMLElement {
            constructor() {
              super();
              side.internals.push(this.attachInternals());
            }
          });
          return true;
        } catch {
          return false;
        }
      });
    });
    expect(claimed).toEqual([]);

    // All three of our elements work with the names taken.
    const mid = fake.postWire(bob, 'Bob', await encrypt(alice, bob, 'chỉ mình bạn đọc'));
    await goTo(alice, bob, 'on');
    await reads(alice, mid, 'chỉ mình bạn đọc');
    await sendSecure(alice, 'trả lời');
    await until('the answer arrives', () => fake.texts(bob).length === 2);
    await openEditBox(page, true);
    await toastText(alice).waitText('Đã chặn');
    const reached = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('tce-bar, tce-message, tce-toast')].map((element) => {
        try {
          return [element.localName, element.attachInternals().shadowRoot !== null];
        } catch {
          return [element.localName, element.shadowRoot !== null];
        }
      }),
    );
    expect(new Set(reached.map(([name]) => name))).toEqual(new Set(['tce-bar', 'tce-message', 'tce-toast']));
    expect(reached.filter(([, open]) => open)).toEqual([]);
    expect(await page.evaluate(() => (window as unknown as { internals: unknown[] }).internals.length)).toBe(0);
  });
});

describe("Teams' own box", () => {
  it('sends nothing to a protected chat from a second box; the notice leaves the page usable', async () => {
    const { alice, page, bob, carol } = await start();
    await goTo(alice, carol, 'no-recipient');
    await page.evaluate((chat) => {
      const side = window as unknown as PageSide;
      side.log = [];
      const make = (tag: string, attributes: Record<string, string>, ...children: Element[]) => {
        const element = document.createElement(tag);
        for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
        element.append(...children);
        return element;
      };
      const editor = make('div', { id: 'second', 'data-tid': 'ckeditor', role: 'textbox', contenteditable: 'true', style: 'height: 30px' });
      const button = make('button', { id: 'second-send', 'data-tid': 'sendMessageCommands-send', 'data-track-thread-id': chat });
      button.textContent = '>';
      editor.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        side.log.push(`enter ${editor.textContent}`);
      });
      button.addEventListener('click', () => side.log.push(`click ${editor.textContent}`));
      document.querySelector('main')?.append(make('div', { 'data-tid': 'chat-pane-compose-message-footer' }, editor, button));
    }, bob);
    const send = async () => {
      await page.click('#second');
      await page.keyboard.press('Enter');
      await page.click('#second-send');
    };
    await page.click('#second');
    await page.keyboard.type('mat');
    await send();
    expect(await pageLog(page)).toEqual([]);
    await toastText(alice).waitText('đang bật mã hoá');

    // The notice is far from the box, and what lies under it can still be clicked.
    const notice = await page.locator('tce-toast').boundingBox();
    if (!notice) throw new Error('The notice is not on screen');
    const footer = await page.locator('#second').boundingBox();
    expect(notice.y + notice.height).toBeLessThan(300);
    expect(footer?.y ?? 0).toBeGreaterThan(400);
    await page.evaluate(({ x, y, width, height }) => {
      const under = document.createElement('button');
      under.style.cssText = `position: fixed; z-index: 1000; left: ${x}px; top: ${y}px; width: ${width}px; height: ${height}px`;
      under.addEventListener('click', () => (window as unknown as PageSide).log.push('under'));
      document.body.append(under);
    }, notice);
    await page.mouse.click(notice.x + notice.width / 2, notice.y + notice.height / 2);
    expect(await pageLog(page)).toEqual(['under']);
    await alice.ui.get('tce-toast', 'toast-close').click();
    await page.waitForSelector('tce-toast', { state: 'detached' });
    expect(await pageLog(page)).toEqual(['under']);

    // The same box for a chat that is not protected is left alone.
    await page.$eval('#second-send', (button, chat) => button.setAttribute('data-track-thread-id', chat), carol);
    await send();
    expect(await pageLog(page)).toEqual(['under', 'enter mat', 'click mat']);
  });

  it('is told about a message that left right before another chat was opened', async () => {
    const { fake } = session;
    const { alice, page, bob, carol } = await start();
    await goTo(alice, bob, 'on');
    // The user's click on Carol comes as the very next thing after Teams has taken the message.
    await page.evaluate(([send, chat]) => {
      document.addEventListener('click', (event) => {
        if (!(event.target as Element).closest(send)) return;
        setTimeout(() => document.querySelector<HTMLElement>(`[data-mock-chat="${chat}"]`)?.click());
      });
    }, [SEND, carol] as const);
    const input = alice.ui.bar('secure-input');
    await input.type('chỉ một lần');
    await page.keyboard.press('Enter');
    await alice.composerIn(carol);
    await barShows(alice, 'no-recipient');
    await until('the message arrives', () => fake.texts(bob).length === 1);
    await goTo(alice, bob, 'on');
    expect(await input.value()).toBe('');
    expect(await alice.ui.bar('secure-error').text()).toBe('');
    expect(await toastText(alice).exists()).toBe(false);
    expect(fake.texts(carol)).toEqual([]);
  });

  it('sends nothing in any chat after the extension was reloaded, until F5', async () => {
    const { fake } = session;
    const { alice, page, bob, carol } = await start(false);
    await goTo(alice, carol, 'no-recipient');
    await alice.typeInTeams('trước');
    await page.keyboard.press('Enter');
    await until('the plain message arrives', () => fake.texts(carol).length === 1);

    const cdp = await page.context().newCDPSession(page);
    const contexts: { id: number; origin: string }[] = [];
    cdp.on('Runtime.executionContextCreated', ({ context }) => contexts.push(context));
    await cdp.send('Runtime.enable');
    const ours = contexts.find((context) => context.origin === `chrome-extension://${alice.extensionId}`);
    if (!ours) throw new Error('The content script was not found');

    const extensions = await alice.context.newPage();
    await extensions.goto('chrome://extensions');
    await extensions.evaluate(async (id) => {
      type Api = { updateProfileConfiguration(update: object): Promise<void>; reload(id: string, options: object): Promise<void> };
      const { developerPrivate } = chrome as unknown as { developerPrivate: Api };
      await developerPrivate.updateProfileConfiguration({ inDeveloperMode: true });
      await developerPrivate.reload(id, { failQuietly: true });
    }, alice.extensionId ?? '');
    await extensions.close();
    await page.bringToFront();
    await until('the content script has lost its extension', async () => {
      const { result } = await cdp.send('Runtime.evaluate', { contextId: ours.id, expression: 'String(chrome.runtime?.id)' });
      return result.value === 'undefined';
    });

    await alice.typeInTeams('sau');
    await page.keyboard.press('Enter');
    await toastText(alice).waitText(describeError('EXTENSION_RELOADED'));
    await alice.clickTeamsSend();
    const notes = fake.notes('Alice');
    await alice.openChat(notes);
    await alice.composerIn(notes);
    await alice.typeInTeams('ghi chú');
    await page.keyboard.press('Enter');
    await settle(page);
    expect(fake.messagesPosted().map((message) => message.text)).toEqual(['trước']);

    await page.reload();
    await page.waitForSelector(EDITOR);
    await goTo(alice, bob, 'off');
    await turnOn(alice);
    await sendSecure(alice, 'sau F5');
    await until('the encrypted message arrives', () => fake.texts(bob).length === 1);
    expect(fake.texts(bob)[0]?.startsWith(MARKER)).toBe(true);
    await goTo(alice, carol, 'no-recipient');
    await alice.clickTeamsSend();
    await until('Carol gets what was held back', () => fake.texts(carol).length === 2);
    expect(fake.texts(carol)).toEqual(['trước', 'sau']);
  });
});
