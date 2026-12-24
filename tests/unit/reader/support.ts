import { vi } from 'vitest';
import type { Backend, ConversationStatus, MessageReader, SettingsView } from '../../../src/content/contracts';
import { createMessageReader } from '../../../src/content/reader';
import { shadowRootOf } from '../../../src/content/ui/dom';
import { encryptedWire, publicKeyWire, wireLines } from '../../../src/shared/wire';
import type { RpcMethod } from '../../../src/shared/rpc';
import type { ConversationSettings, IdentityInfo } from '../../../src/shared/types';

export const WIRE_A = encryptedWire('QUFB');
export const WIRE_B = encryptedWire('QkJC');
export const KEY_WIRE = publicKeyWire('S0VZ');
export const CHAT = '19:a_b@unq.gbl.spaces';
export const THEIR_KEY = { spki: 'S0VZ', fingerprint: 'ab12'.repeat(16), bits: 3072 };
export const OTHER_KEY = { spki: 'T1RI', fingerprint: 'cd34'.repeat(16), bits: 3072 };

type Handler = (params: never) => unknown;

/** Answers each method with the handler given for it; an unexpected method fails the test. */
export function fakeBackend(handlers: Partial<Record<RpcMethod, Handler>>) {
  const call = vi.fn(async (method: RpcMethod, params: unknown) => {
    const handler = handlers[method];
    if (!handler) throw new Error(`Unexpected call: ${method}`);
    return handler(params as never);
  });
  return { backend: { call } as unknown as Backend, call };
}

export function fakeSettings() {
  const listeners = new Set<() => void>();
  const chats = new Map<string, ConversationSettings>();
  const state = {
    loaded: true as boolean,
    identity: null as IdentityInfo | null,
    preferences: { codeBlock: true },
    conversation: (id: string) => chats.get(id) ?? null,
    titled: () => [],
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    refresh: vi.fn(async () => undefined),
  } satisfies SettingsView;
  return {
    view: state,
    listeners,
    notify: () => listeners.forEach((listener) => listener()),
    save(id: string, keys: (typeof THEIR_KEY)[], enabled = false) {
      chats.set(id, { id, title: 'x', enabled, updatedAt: 1, recipients: keys.map((k) => ({ ...k, addedAt: 1 })) });
    },
    setIdentity(fingerprint: string | null) {
      state.identity = fingerprint
        ? { spki: 'TUlORQ==', fingerprint, bits: 3072, createdAt: 1, origin: 'generated' }
        : null;
    },
  };
}

export const direct: ConversationStatus = { kind: 'ready', id: CHAT, title: 'Lan', type: 'direct' };

export function setup(
  handlers: Partial<Record<RpcMethod, Handler>>,
  options: { trustClicks?: boolean; status?: ConversationStatus } = {},
) {
  document.body.replaceChildren();
  const settings = fakeSettings();
  const { backend, call } = fakeBackend(handlers);
  const chat = { status: options.status ?? direct };
  /** On the real page every call searches the whole page. */
  const conversation = vi.fn(() => chat.status);
  const reader: MessageReader = createMessageReader({
    backend,
    settings: settings.view,
    conversation,
    doc: document,
    ...(options.trustClicks === false ? {} : { isUserEvent: () => true }),
  });
  return { reader, settings, call, chat, conversation };
}

let nextId = 1;

/** A message as Teams renders it. Test markup only: shipped code never parses HTML. */
export function message(inner: string, { sentByUser = false } = {}): { row: HTMLElement; bubble: HTMLElement; content: HTMLElement } {
  const mid = String(nextId++);
  const row = document.createElement('div');
  row.setAttribute('data-tid', 'chat-pane-item');
  row.innerHTML = `<div class="${sentByUser ? 'fui-ChatMyMessage' : 'fui-ChatMessage'}"><div data-tid="chat-pane-message" data-mid="${mid}" class="bubble"><button data-tid="message-actions-menu-hidden-button"></button><div id="content-${mid}" data-message-content="">${inner}</div></div></div>`;
  document.body.appendChild(row);
  return {
    row,
    bubble: row.querySelector<HTMLElement>('.bubble')!,
    content: row.querySelector<HTMLElement>('[data-message-content]')!,
  };
}

/** The wire as it stands in HTML source. */
export function html(wire: string): string {
  return wire.replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

const BLOCK_ID = 'codeBlockEditor-5f0c1b2e-8a51-4f7e-9d3c-2b7a64f0c1de';
/** What Teams puts before a code block in the HTML of a message. */
export const BLOCK_ANCHOR = `<p itemtype="http://schema.skype.com/CodeBlockEditor" id="${BLOCK_ID}"></p>`;

export function pre(inside: string): string {
  return `<pre class="language-plaintext" itemid="${BLOCK_ID}"><code>${inside}</code></pre>`;
}

/** The content of a message as this version sends it; `around` makes the block out of the code. */
export function codeMessage(wire: string, around: (code: string) => string = (code) => BLOCK_ANCHOR + pre(code)): string {
  const { marker, code } = wireLines(wire);
  return `<p>${html(marker)}</p>${around(html(code))}`;
}

/** Text and buttons of Teams in a message that the user still sees. */
export function stillVisible(content: Element): string[] {
  const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  const seen: string[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement!;
    if ((node instanceof Element ? node : parent).closest('[data-tce-hidden], tce-message')) continue;
    if (node instanceof Element) {
      if (node.localName === 'button') seen.push(`button ${node.getAttribute('aria-label') ?? node.textContent}`);
    } else if (node.textContent!.trim() !== '' && !parent.closest('button') && !parent.hasAttribute('data-tce-bare')) {
      seen.push(node.textContent!);
    }
  }
  return seen;
}

export function hosts(within: ParentNode = document): HTMLElement[] {
  return [...within.querySelectorAll<HTMLElement>('tce-message')];
}

/** An element in the shadow root of the only host in `within`. */
export function ref(within: ParentNode, name: string): HTMLElement | null {
  const found = hosts(within);
  if (found.length !== 1) throw new Error(`Expected one host, found ${found.length}`);
  return shadowRootOf(found[0]!)!.querySelector<HTMLElement>(`[data-ref="${name}"]`);
}

export function textOf(within: ParentNode, name: string): string | null {
  return ref(within, name)?.textContent ?? null;
}

export async function settle(): Promise<void> {
  for (let i = 0; i < 3; i++) await new Promise((resolve) => setTimeout(resolve, 0));
}

export function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
