import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { vi } from 'vitest';
import { AppError, type ErrorCode } from '../../../src/shared/errors';
import type { RpcMethod, RpcMap } from '../../../src/shared/rpc';
import { DEFAULT_PREFERENCES, type ConversationSettings, type IdentityInfo, type Preferences } from '../../../src/shared/types';
import type { Call } from '../../../src/ui/options/kit';
import { startOptionsPage } from '../../../src/ui/options/page';

export type PageName = 'options' | 'popup' | 'decrypt';

export function readPage(page: PageName, file: 'index.html' | 'style.css' = 'index.html'): string {
  return readFileSync(join(process.cwd(), 'src/ui', page, file), 'utf8');
}

export function parsePage(page: PageName): Document {
  return new DOMParser().parseFromString(readPage(page), 'text/html');
}

/** Puts the real page in the document. Its script does not run: the tests start the page themselves. */
export function openPage(page: PageName): void {
  document.replaceChild(document.importNode(parsePage(page).documentElement, true), document.documentElement);
}

export const FP_A = '30f232a20ea2bf271c5d88e041b79a63'.padEnd(64, '0');
export const FP_B = 'aaaabbbbccccddddeeeeffff00001111'.padEnd(64, '0');
export const FP_C = '1234567890abcdef1234567890abcdef'.padEnd(64, '0');

export function identity(fingerprint = FP_A, extra: Partial<IdentityInfo> = {}): IdentityInfo {
  return {
    spki: 'AAAA',
    fingerprint,
    bits: 3072,
    createdAt: new Date(2026, 11, 20).getTime(),
    origin: 'generated',
    ...extra,
  };
}

export function conversation(id: string, extra: Partial<ConversationSettings> = {}): ConversationSettings {
  return {
    id,
    title: `Chat ${id}`,
    enabled: false,
    recipients: [{ spki: 'BBBB', fingerprint: FP_B, bits: 3072, addedAt: 1 }],
    updatedAt: 1,
    ...extra,
  };
}

type Handlers = { [M in RpcMethod]?: (params: RpcMap[M]['params']) => RpcMap[M]['result'] | Promise<RpcMap[M]['result']> };

export interface Store {
  identity: IdentityInfo | null;
  conversations: ConversationSettings[];
  old: IdentityInfo[];
  preferences: Preferences;
}

/** A background with just enough behaviour to see that the pages read their data again. */
export function fakeBackground(store: Store, overrides: Handlers = {}) {
  const handlers: Handlers = {
    'state.get': () => ({ identity: store.identity, conversations: store.conversations, preferences: store.preferences }),
    'preferences.set': (preferences) => (store.preferences = preferences),
    'identity.listOld': () => store.old,
    'identity.generate': ({ bits }) => {
      if (store.identity) store.old = [store.identity, ...store.old];
      return (store.identity = identity(FP_C, { bits }));
    },
    'identity.import': () => (store.identity = identity(FP_C, { origin: 'imported' })),
    'identity.exportPrivatePem': () => ({ pem: 'PRIVATE-PEM' }),
    'publicKey.exportPem': () => ({ pem: 'PUBLIC-PEM' }),
    'identity.deleteOld': ({ fingerprint }) => {
      store.old = store.old.filter((key) => key.fingerprint !== fingerprint);
      return null;
    },
    'conversation.delete': ({ conversationId }) => {
      store.conversations = store.conversations.filter((item) => item.id !== conversationId);
      return null;
    },
    'conversation.setEnabled': ({ conversation: { id }, enabled }) => {
      store.conversations = store.conversations.map((item) => (item.id === id ? { ...item, enabled } : item));
      return store.conversations.find((item) => item.id === id)!;
    },
    'options.open': () => null,
    ...overrides,
  };
  const spy = vi.fn(async (method: RpcMethod, params: unknown): Promise<unknown> => {
    const handler = handlers[method] as ((params: unknown) => unknown) | undefined;
    if (!handler) throw new Error(`Unexpected call: ${method}`);
    return handler(params);
  });
  let listener: (() => void) | null = null;
  return {
    call: spy as unknown as Call,
    calls: (method: RpcMethod) => spy.mock.calls.filter(([name]) => name === method).map(([, params]) => params),
    onStateChanged: (next: () => void) => {
      listener = next;
      return () => (listener = null);
    },
    stateChanged: () => listener?.(),
  };
}

export function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => ((resolve = yes), (reject = no)));
  return { promise, resolve, reject };
}

export function get<T extends HTMLElement = HTMLElement>(ref: string, index = 0): T {
  const element = document.querySelectorAll<T>(`[data-ref="${ref}"]`)[index];
  if (!element) throw new Error(`No element "${ref}"`);
  return element;
}
export const count = (ref: string): number => document.querySelectorAll(`[data-ref="${ref}"]`).length;
export const click = (ref: string, index = 0): void => get(ref, index).click();
export const text = (ref: string, index = 0): string => get(ref, index).textContent ?? '';

/** Lets everything that waits on already settled promises run. */
export const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

export const fullStore = (store: Partial<Store>): Store => ({
  identity: null, conversations: [], old: [], preferences: DEFAULT_PREFERENCES, ...store,
});

/** Puts a file into a file input, as the user does. */
export function pick(ref: string, file: File): void {
  const input = get<HTMLInputElement>(ref);
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

/** Types `value` into a field, in place of what was there. */
export function fill(ref: string, value: string): void {
  const field = get<HTMLTextAreaElement>(ref);
  field.value = value;
  field.dispatchEvent(new Event('input', { bubbles: true }));
}

/** Starts the options page on what is stored; the page must be open already. */
export async function startOptions(store: Partial<Store> = {}, overrides: Handlers = {}) {
  const full = fullStore(store);
  const background = fakeBackground(full, overrides);
  await startOptionsPage(background);
  return { background, store: full };
}

/** A handler that refuses. */
export const fail = (code: ErrorCode) => (): never => {
  throw new AppError(code);
};

/** Everything a person or a script could find in the page, field contents included. */
export function pageContent(): string {
  const values = [...document.querySelectorAll<HTMLTextAreaElement>('input, textarea')].map((item) => item.value);
  return document.documentElement.outerHTML + values.join('\n');
}
