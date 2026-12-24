/**
 * Our elements live in closed shadow roots, which Playwright's locators cannot enter. The DevTools
 * protocol can, so this finds them there and uses them with real mouse and keyboard events.
 */
import type { CDPSession, Page } from 'playwright-core';
import { until } from './wait';

/** The part of DOM.Node of the DevTools protocol used here; playwright-core does not export its types. */
interface CdpNode {
  backendNodeId: number;
  nodeType: number;
  nodeName: string;
  localName: string;
  nodeValue: string;
  attributes?: string[];
  children?: CdpNode[];
  shadowRoots?: CdpNode[];
}

export type HostName = 'tce-bar' | 'tce-message' | 'tce-toast';

export interface Point {
  x: number;
  y: number;
}

function attribute(node: CdpNode, name: string): string | undefined {
  const list = node.attributes ?? [];
  for (let i = 0; i < list.length; i += 2) if (list[i] === name) return list[i + 1];
  return undefined;
}

function childrenOf(node: CdpNode): CdpNode[] {
  return [...(node.shadowRoots ?? []), ...(node.children ?? [])];
}

function search(node: CdpNode, matches: (node: CdpNode) => boolean): CdpNode | null {
  if (matches(node)) return node;
  for (const child of childrenOf(node)) {
    const found = search(child, matches);
    if (found) return found;
  }
  return null;
}

function outline(node: CdpNode, depth: number): string {
  const pad = '  '.repeat(depth);
  if (node.nodeType === 3) return node.nodeValue.trim() ? `${pad}"${node.nodeValue.trim().slice(0, 160)}"\n` : '';
  if (node.nodeName === 'STYLE') return '';
  const names = ['data-ref', 'data-state', 'aria-checked', 'hidden', 'disabled', 'data-theme'];
  const shown = names.flatMap((name) => {
    const value = attribute(node, name);
    return value === undefined ? [] : [` ${name}="${value}"`];
  });
  const line = node.nodeType === 1 ? `${pad}<${node.localName}${shown.join('')}>\n` : '';
  return line + childrenOf(node).map((child) => outline(child, depth + 1)).join('');
}

export class ClosedDom {
  private constructor(
    readonly page: Page,
    private readonly cdp: CDPSession,
  ) {}

  static async attach(page: Page): Promise<ClosedDom> {
    return new ClosedDom(page, await page.context().newCDPSession(page));
  }

  /** An element of one of our hosts, looked up anew at every use. */
  get(host: HostName, ref: string): ClosedElement {
    return new ClosedElement(this, this.cdp, `${ref} in <${host}>`, async () => {
      const root = await this.document();
      return this.inHosts(root, host, ref);
    });
  }

  bar(ref: string): ClosedElement {
    return this.get('tce-bar', ref);
  }

  /** An element in the frame of one message. */
  message(mid: string, ref: string): ClosedElement {
    return new ClosedElement(this, this.cdp, `${ref} of message ${mid}`, async () => {
      const root = await this.document();
      const holdsMessage = (node: CdpNode) => search(node, (inner) => attribute(inner, 'data-mid') === mid) !== null;
      const row = search(root, (node) => attribute(node, 'data-tid') === 'chat-pane-item' && holdsMessage(node));
      return row && this.inHosts(row, 'tce-message', ref);
    });
  }

  /** What our elements look like now, for error messages. */
  async dump(): Promise<string> {
    const parts: string[] = [];
    const visit = (node: CdpNode) => {
      if (node.localName?.startsWith('tce-')) parts.push(outline(node, 0));
      else childrenOf(node).forEach(visit);
    };
    visit(await this.document());
    return parts.join('') || 'None of our elements is on the page.';
  }

  private async document(): Promise<CdpNode> {
    return (await this.cdp.send('DOM.getDocument', { depth: -1, pierce: true })).root;
  }

  private inHosts(root: CdpNode, host: HostName, ref: string): CdpNode | null {
    if (root.localName === host) {
      const found = search(root, (node) => attribute(node, 'data-ref') === ref);
      if (found) return found;
    }
    for (const child of childrenOf(root)) {
      const found = this.inHosts(child, host, ref);
      if (found) return found;
    }
    return null;
  }
}

export class ClosedElement {
  constructor(
    private readonly dom: ClosedDom,
    private readonly cdp: CDPSession,
    readonly name: string,
    private readonly lookUp: () => Promise<CdpNode | null>,
  ) {}

  async exists(): Promise<boolean> {
    return (await this.lookUp()) !== null;
  }

  /** On screen, not only in the DOM. */
  async visible(): Promise<boolean> {
    if (!(await this.exists())) return false;
    return this.run<boolean>(
      'function () { const b = this.getBoundingClientRect(); return b.width > 0 && b.height > 0 && this.checkVisibility({ visibilityProperty: true }); }',
    ).catch(() => false);
  }

  /** Text as the user sees it, with line breaks. */
  text(): Promise<string> {
    return this.run<string>('function () { return this.innerText; }');
  }

  value(): Promise<string> {
    return this.run<string>('function () { return this.value; }');
  }

  async attribute(name: string): Promise<string | null> {
    const node = await this.lookUp();
    return (node && attribute(node, name)) ?? null;
  }

  /** Notes from now on whenever the element loses the focus; the result tells how often it has. */
  async watchFocus(): Promise<() => Promise<number>> {
    await this.run("function () { this.lost = 0; this.addEventListener('blur', () => this.lost++); }");
    return () => this.run<number>('function () { return this.lost; }');
  }

  waitVisible(timeout?: number): Promise<true> {
    return this.wait(`${this.name} is visible`, () => this.visible(), timeout) as Promise<true>;
  }

  waitHidden(timeout?: number): Promise<true> {
    return this.wait(`${this.name} is gone or hidden`, async () => !(await this.visible()), timeout) as Promise<true>;
  }

  async waitText(expected: string, timeout?: number): Promise<void> {
    await this.wait(`${this.name} shows ${JSON.stringify(expected)}`, async () => (await this.text()).includes(expected), timeout);
  }

  async waitValue(expected: string, timeout?: number): Promise<void> {
    await this.wait(`${this.name} holds ${JSON.stringify(expected)}`, async () => (await this.value()) === expected, timeout);
  }

  async waitAttribute(name: string, expected: string, timeout?: number): Promise<void> {
    await this.wait(`${this.name} has ${name}=${expected}`, async () => (await this.attribute(name)) === expected, timeout);
  }

  /** A real click in the middle, once the element is visible, enabled and not covered. */
  async click(timeout?: number): Promise<void> {
    const point = await this.wait(`${this.name} can be clicked`, () => this.clickablePoint(), timeout);
    await this.dom.page.mouse.click(point.x, point.y);
  }

  /** A real click wherever the element is, even when it is disabled. */
  async clickAnyway(): Promise<void> {
    await this.waitVisible();
    const point = await this.middle();
    await this.dom.page.mouse.click(point.x, point.y);
  }

  async focus(): Promise<void> {
    await this.waitVisible();
    const node = await this.lookUp();
    if (!node) throw new Error(`${this.name} is not on the page`);
    await this.cdp.send('DOM.focus', { backendNodeId: node.backendNodeId });
  }

  /** Clicks the field and types; a line break is typed as Shift+Enter. */
  async type(text: string): Promise<void> {
    await this.click();
    await typeText(this.dom.page, text);
  }

  /** Clicks the field and puts the whole text in at once, as an input method or a paste would. */
  async insert(text: string): Promise<void> {
    await this.click();
    await this.dom.page.keyboard.insertText(text);
  }

  private wait<T>(what: string, probe: () => Promise<T>, timeout?: number): Promise<NonNullable<T>> {
    return until(what, probe, { ...(timeout === undefined ? {} : { timeout }), details: () => this.dom.dump() });
  }

  private async middle(): Promise<Point> {
    const node = await this.lookUp();
    if (!node) throw new Error(`${this.name} is not on the page`);
    const { backendNodeId } = node;
    await this.cdp.send('DOM.scrollIntoViewIfNeeded', { backendNodeId });
    const [x1 = 0, y1 = 0, , , x2 = 0, y2 = 0] = (await this.cdp.send('DOM.getBoxModel', { backendNodeId })).model.border;
    return { x: (x1 + x2) / 2, y: (y1 + y2) / 2 };
  }

  private async clickablePoint(): Promise<Point | null> {
    if (!(await this.visible())) return null;
    const point = await this.middle();
    const free = await this.run<boolean>(
      `function (x, y) {
        const top = this.getRootNode().elementFromPoint(x, y);
        return !this.disabled && (top === this || this.contains(top));
      }`,
      point.x,
      point.y,
    );
    return free ? point : null;
  }

  private async run<T>(functionDeclaration: string, ...args: (string | number)[]): Promise<T> {
    const node = await this.lookUp();
    if (!node) throw new Error(`${this.name} is not on the page`);
    const { object } = await this.cdp.send('DOM.resolveNode', { backendNodeId: node.backendNodeId });
    const { result, exceptionDetails } = await this.cdp.send('Runtime.callFunctionOn', {
      functionDeclaration,
      arguments: args.map((value) => ({ value })),
      returnByValue: true,
      ...(object.objectId === undefined ? {} : { objectId: object.objectId }),
    });
    if (exceptionDetails) throw new Error(`${this.name}: ${exceptionDetails.text}`);
    return result.value as T;
  }
}

/** Types into whatever has the focus. A line break is Shift+Enter, because Enter sends. */
export async function typeText(page: Page, text: string): Promise<void> {
  for (const [index, line] of text.split('\n').entries()) {
    if (index > 0) await page.keyboard.press('Shift+Enter');
    await page.keyboard.type(line);
  }
}
