import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium, type BrowserContext, type Page } from 'playwright-core';
import { TEAMS_ORIGINS } from '../../../src/shared/constants';
import { RPC_CHANNEL, type RpcMethod, type RpcParams, type RpcResponse, type RpcResult } from '../../../src/shared/rpc';
import type { EditorElement, MockHooks, SeenEvent } from '../mock/protocol';
import { ClosedDom, typeText } from './closed-dom';
import type { FakeTeams } from './fake-teams';
import { chromiumPath, DIST } from './paths';
import { until } from './wait';

export interface LaunchOptions {
  /** true: the built extension. false: none. A path: that unpacked extension. */
  extension?: boolean | string;
  /** How long the message box lags behind the header after a change of chat, in ms. */
  switchDelay?: number;
  /** How many clicks on Teams' send button do nothing. */
  ignoreClicks?: number;
  theme?: 'light' | 'dark';
  /** Where Teams is opened; default: the first address that the extension serves. */
  origin?: string;
  /** false: Teams' editor makes no code block of what is pasted. */
  codeBlocks?: boolean;
  /** true: nothing holds the head of a shown code block and its code together. */
  codePartsApart?: boolean;
  /** Teams' editor takes in what is pasted only after so many ms. */
  pasteDelay?: number;
  /** Teams' editor takes in everything that is pasted two times. */
  pasteTwice?: boolean;
}

const EDITOR = '[data-tid="ckeditor"]';
const SEND = '[data-tid$="MessageCommands-send"]';

/**
 * After its installation our extension opens the options page, in the empty first tab if there is
 * one. A test that used that tab right away would have it navigate under its feet.
 */
async function tabBesideWelcome(context: BrowserContext): Promise<Page> {
  const find = () => context.pages().find((page) => page.url().endsWith('/options.html'));
  await until('the options page opens after the installation', () => find() !== undefined);
  const page = await context.newPage();
  await find()?.close();
  return page;
}

/** One person: a browser of their own with the extension in it, and Teams open. */
export class TeamsUser {
  private readonly problems: string[] = [];
  private control: Promise<Page> | null = null;
  private closed = false;

  private constructor(
    readonly name: string,
    readonly context: BrowserContext,
    readonly page: Page,
    readonly ui: ClosedDom,
    readonly extensionId: string | null,
    private readonly profile: string,
  ) {}

  static async launch(fake: FakeTeams, name: string, options: LaunchOptions = {}): Promise<TeamsUser> {
    const { extension = true, theme = 'light', origin = TEAMS_ORIGINS[0] ?? '' } = options;
    const path = extension === true ? DIST : extension;
    if (path !== false && !existsSync(join(path, 'manifest.json'))) {
      throw new Error(`No built extension in ${path}. Run "npm run build" first, or set TCE_DIST.`);
    }
    fake.notes(name);
    const profile = mkdtempSync(join(tmpdir(), 'tce-e2e-'));
    let context: BrowserContext | null = null;
    try {
      context = await chromium.launchPersistentContext(profile, {
        executablePath: chromiumPath(),
        headless: true,
        colorScheme: theme,
        viewport: { width: 1000, height: 720 },
        acceptDownloads: true,
        args: [
          // A second fence behind the routes: names do not resolve.
          '--host-resolver-rules=MAP * ~NOTFOUND',
          ...(path === false ? [] : [`--disable-extensions-except=${path}`, `--load-extension=${path}`]),
        ],
      });
      context.setDefaultTimeout(8_000);
      // A request can outlive its page; that is no error.
      await context.route(/^https?:/, (route) =>
        fake.handle(name, route).catch((error: unknown) => {
          if (!user?.closed) user?.problems.push(`server: ${String(error)}`);
        }),
      );
      let id: string | null = null;
      if (path !== false) {
        const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
        id = new URL(worker.url()).host;
      }
      const page = extension === true ? await tabBesideWelcome(context) : (context.pages()[0] ?? (await context.newPage()));
      const user: TeamsUser = new TeamsUser(name, context, page, await ClosedDom.attach(page), id, profile);
      user.watch(page);
      const query = new URLSearchParams({
        switch: String(options.switchDelay ?? 0),
        ignoreClicks: String(options.ignoreClicks ?? 0),
        codeBlocks: options.codeBlocks === false ? 'none' : 'yes',
        codeParts: options.codePartsApart ? 'apart' : 'together',
        pasteDelay: String(options.pasteDelay ?? 0),
        paste: options.pasteTwice ? 'twice' : 'once',
        theme,
      });
      await page.goto(`${origin}/?${query}`);
      await page.waitForSelector(EDITOR);
      return user;
    } catch (error) {
      await context?.close().catch(() => undefined);
      rmSync(profile, { recursive: true, force: true });
      throw error;
    }
  }

  /** Opens one of the extension's own pages in a new tab. */
  async openExtensionPage(file: 'options.html' | 'popup.html'): Promise<Page> {
    if (!this.extensionId) throw new Error('This browser has no extension');
    const page = await this.context.newPage();
    this.watch(page);
    await page.goto(`chrome-extension://${this.extensionId}/${file}`);
    return page;
  }

  /** Opens a file from the disk in a new tab. */
  async openFile(path: string): Promise<Page> {
    const page = await this.context.newPage();
    this.watch(page);
    await page.goto(pathToFileURL(path).href);
    return page;
  }

  openOptions(): Promise<Page> {
    return this.openExtensionPage('options.html');
  }

  /**
   * Asks the background from a page of the extension, to prepare a test or to look at what is
   * stored. Rejects with the error code when the background refuses.
   */
  async rpc<M extends RpcMethod>(method: M, params: RpcParams<M>): Promise<RpcResult<M>> {
    this.control ??= this.openOptions().then(async (page) => {
      await this.page.bringToFront();
      return page;
    });
    const page = await this.control;
    const response = (await page.evaluate((request) => chrome.runtime.sendMessage(request), {
      channel: RPC_CHANNEL,
      method,
      params,
    })) as RpcResponse<M> | undefined;
    if (response?.ok) return response.value;
    throw new Error(`${method} was refused: ${response?.code ?? 'no answer'}`);
  }

  /** Opens a chat from the list and waits for its header; the message box may follow later. */
  async openChat(id: string): Promise<void> {
    await this.page.click(`[data-mock-chat="${id}"]`);
    await this.page.waitForSelector(`[id="chat-header-${id}"]`);
  }

  /** Waits until the message box belongs to this chat too. */
  async composerIn(id: string): Promise<void> {
    await this.page.waitForSelector(`${SEND}[data-track-thread-id="${id}"]`);
  }

  /** Types into Teams' own box with real keys. */
  async typeInTeams(text: string): Promise<void> {
    await this.page.click(EDITOR);
    await typeText(this.page, text);
  }

  clickTeamsSend(): Promise<void> {
    return this.page.click(SEND);
  }

  /** What Teams' own box holds, as HTML. */
  teamsBox(): Promise<string> {
    return this.page.$eval(EDITOR, (element) => (element as EditorElement).ckeditorInstance.getData());
  }

  bubble(mid: string) {
    return this.page.locator(`[data-tid="chat-pane-message"][data-mid="${mid}"]`);
  }

  /** Waits for the frame we put around a message. */
  async frame(mid: string, kind: 'pending' | 'ok' | 'error' | 'key', timeout = 8_000): Promise<void> {
    const probe = async () => (await this.bubble(mid).getAttribute('data-tce-frame', { timeout: 500 })) === kind;
    await until(`${this.name} sees message ${mid} with frame "${kind}"`, probe, { timeout, details: () => this.ui.dump() });
  }

  /** Presses the button that Teams puts on the code block of a message; returns what is then on the clipboard. */
  async copyCode(mid: string): Promise<string> {
    await this.context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(this.page.url()).origin });
    await this.page.evaluate(() => navigator.clipboard.writeText(''));
    await this.bubble(mid).getByRole('button', { name: 'Copy' }).click();
    return until('something is on the clipboard', () => this.page.evaluate(() => navigator.clipboard.readText()));
  }

  /** Unmounts and mounts all messages. */
  remount(): Promise<void> {
    return this.page.evaluate(() => (window as unknown as { __mockTeams: MockHooks }).__mockTeams.remount());
  }

  /** Key, input and paste events that scripts of the page could observe. */
  seenByPage(): Promise<SeenEvent[]> {
    return this.page.evaluate(() => (window as unknown as { __mockTeams: MockHooks }).__mockTeams.seen);
  }

  ignoredClicks(): Promise<number> {
    return this.page.evaluate(() => (window as unknown as { __mockTeams: MockHooks }).__mockTeams.ignoredClicks);
  }

  /** Everything a script of the page can read from its DOM: markup, field values, the editor. */
  async pageContent(): Promise<string> {
    const dom = await this.page.evaluate(() => {
      const fields = [...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea')];
      return [document.documentElement.outerHTML, document.body.innerText, document.title, ...fields.map((f) => f.value)].join('\n');
    });
    return `${dom}\n${await this.teamsBox()}`;
  }

  /** Uncaught exceptions and console errors since the last call, from any page of this browser. */
  takeProblems(): string[] {
    return this.problems.splice(0).map((problem) => `${this.name}: ${problem}`);
  }

  async close(): Promise<void> {
    this.closed = true;
    await this.context.close().catch(() => undefined);
    rmSync(this.profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }

  private watch(page: Page): void {
    page.on('pageerror', (error) => this.problems.push(`uncaught: ${error.message}`));
    page.on('console', (message) => {
      if (message.type() === 'error') this.problems.push(`console: ${message.text()}`);
    });
    // Deleting something may ask first; the tests always mean it.
    page.on('dialog', (dialog) => void dialog.accept().catch(() => undefined));
  }
}
