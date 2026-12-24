import { vi } from 'vitest';
import type { RpcMethod } from '../../../src/shared/rpc';
import { encryptedWire, publicKeyWire } from '../../../src/shared/wire';
import type { ConversationSettings, IdentityInfo, RecipientKey } from '../../../src/shared/types';
import type {
  Backend,
  ChatBar,
  ComposerHandle,
  ConversationStatus,
  ConversationType,
  SettingsView,
  ShieldHandlers,
  TeamsPage,
} from '../../../src/content/contracts';
import { createChatBar } from '../../../src/content/chatbar/index';
import { byRef, shadowRootOf } from '../../../src/content/ui/dom';

export const A = '19:a_b@unq.gbl.spaces';
export const B = '19:c_d@unq.gbl.spaces';
export const WIRE = encryptedWire('AAAA');
export const KEY_WIRE = publicKeyWire('BBBB');

export const key = (digit: string): RecipientKey => ({
  spki: 'AAAA',
  fingerprint: digit.repeat(64),
  bits: 3072,
  addedAt: 1,
});

export const identity: IdentityInfo = { ...key('f'), createdAt: 1, origin: 'generated' };

export const ready = (id: string, title = 'An', type: ConversationType = 'direct'): ConversationStatus => ({
  kind: 'ready',
  id,
  title,
  type,
});

export function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

/** Lets every settled promise run its callbacks. */
export const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

export function setup({ trusted = true }: { trusted?: boolean } = {}) {
  document.body.replaceChildren();
  const conversations = new Map<string, ConversationSettings>();
  const listeners = new Set<() => void>();
  const state = { loaded: true, failed: false, identity: identity as IdentityInfo | null };

  const settings: SettingsView = {
    get loaded() {
      return state.loaded;
    },
    get identity() {
      return state.identity;
    },
    preferences: { codeBlock: true },
    conversation: (id) => conversations.get(id) ?? null,
    titled: () => [],
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    refresh: vi.fn(async () => changed()),
  };
  const changed = (): void => listeners.forEach((listener) => listener());

  const save = (id: string, enabled: boolean, recipients: RecipientKey[] = [key('1')]): ConversationSettings => {
    const saved = { id, title: 'An', enabled, recipients, updatedAt: 1 };
    conversations.set(id, saved);
    return saved;
  };

  /** Answers of the background; tests replace single entries. */
  const answers: Partial<Record<RpcMethod, (params: never) => unknown>> = {
    'conversation.setEnabled': ({ conversation, enabled }: { conversation: { id: string }; enabled: boolean }) =>
      save(conversation.id, enabled, conversations.get(conversation.id)?.recipients),
    'conversation.saveKeys': ({ conversation }: { conversation: { id: string } }) =>
      save(conversation.id, false, [key('2')]),
    'conversation.removeKey': ({ conversationId }: { conversationId: string }) => save(conversationId, false, []),
    'message.encrypt': () => ({ wire: WIRE }),
    'publicKey.share': () => ({ wire: KEY_WIRE }),
    'options.open': () => null,
  };
  const call = vi.fn(async (method: RpcMethod, params: unknown) => answers[method]?.(params as never));
  const backend = { call } as unknown as Backend;

  const area = document.createElement('div');
  document.body.append(area);
  const makeComposer = (text = ''): ComposerHandle => {
    const footer = document.createElement('div');
    const editor = document.createElement('div');
    editor.tabIndex = 0;
    editor.textContent = text;
    footer.append(editor);
    area.append(footer);
    return { footer, editor };
  };

  /** The chat the box names; follows what the tests hand to sync(). */
  const box = { chatId: null as string | null };
  const page = {
    composer: vi.fn(() => null),
    conversation: vi.fn((): ConversationStatus => ({ kind: 'unknown' })),
    boxChatId: vi.fn(() => box.chatId),
    composerText: vi.fn((composer: ComposerHandle) => composer.editor.textContent ?? ''),
    writtenText: vi.fn((composer: ComposerHandle) => (composer.editor.textContent ?? '').replace(WIRE, '')),
    holdsCode: vi.fn(() => true),
    hasAttachments: vi.fn(() => false),
    clearComposer: vi.fn((composer: ComposerHandle) => {
      composer.editor.textContent = '';
      return true;
    }),
    diagnostics: vi.fn(() => [
      { name: 'Ô soạn tin', ok: true, detail: '1' },
      { name: 'Nút gửi', ok: false, detail: '' },
    ]),
  } satisfies TeamsPage;

  const send = vi.fn(async (_id: string, _wire: string): Promise<void> => undefined);
  const toast = vi.fn();
  let handlers: ShieldHandlers = {};
  const unprotect = vi.fn();
  const shield = {
    protect: vi.fn((_host: HTMLElement, given?: ShieldHandlers) => {
      handlers = given ?? {};
      return unprotect;
    }),
    destroy: vi.fn(),
  };

  const deps = { backend, settings, page, sender: { send }, shield, toast, doc: document, settingsFailed: () => state.failed };
  const created = trusted ? createChatBar(deps, { isTrusted: () => true }) : createChatBar(deps);
  const bar: ChatBar = {
    ...created,
    sync(composer, status) {
      if (status.kind === 'ready') box.chatId = status.id;
      // As on the page, which is asked again after a failed send.
      page.conversation.mockReturnValue(status);
      created.sync(composer, status);
    },
  };
  const host = shield.protect.mock.calls[0]![0];
  const root = shadowRootOf(host)!;
  const $ = <T extends HTMLElement = HTMLElement>(ref: string): T => byRef<T>(root, ref);

  return {
    bar, box, host, root, $, area, makeComposer, page, send, toast, call, answers, state, save, changed, settings,
    unprotect, listeners, conversations,
    barState: () => $('bar').getAttribute('data-state'),
    /** Hidden itself or inside something hidden. */
    shown: (ref: string) => !$(ref).closest('[hidden]'),
    input: () => $<HTMLTextAreaElement>('secure-input'),
    type(ref: string, text: string) {
      const box = $<HTMLTextAreaElement>(ref);
      box.focus();
      box.value = text;
      handlers.input?.(new Event('input'));
    },
    press(name: string, init: KeyboardEventInit = {}) {
      const event = new KeyboardEvent('keydown', { key: name, cancelable: true, ...init });
      handlers.keydown?.(event);
      return event;
    },
    calls: (method: RpcMethod) => call.mock.calls.filter(([name]) => name === method).map(([, params]) => params),
  };
}
