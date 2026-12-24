/**
 * The seams between the parts of the content script. Each part depends on these interfaces and
 * gets its collaborators as arguments; src/content/index.ts wires the real ones together.
 */
import type { RpcMethod, RpcParams, RpcResult } from '../shared/rpc';
import type { ConversationSettings, IdentityInfo, Preferences } from '../shared/types';

/** The background, as the content script sees it. Rejects with AppError only. */
export interface Backend {
  call<M extends RpcMethod>(method: M, params: RpcParams<M>): Promise<RpcResult<M>>;
}

/** What the background has stored, readable without waiting. */
export interface SettingsView {
  /** False until the first load ends. Until then a chat may be protected without this knowing it. */
  readonly loaded: boolean;
  readonly identity: IdentityInfo | null;
  readonly preferences: Preferences;
  conversation(id: string): ConversationSettings | null;
  /** Saved chats shown under this name, for when the page gives no id. */
  titled(title: string): readonly ConversationSettings[];
  /** Calls back after every change; returns the unsubscribe function. */
  subscribe(listener: () => void): () => void;
  refresh(): Promise<void>;
}

export type ConversationType = 'direct' | 'group' | 'self' | 'channel';

/** Which chat is open, as far as the page shows it. */
export type ConversationStatus =
  | { kind: 'ready'; id: string; title: string; type: ConversationType }
  /** The page names two different chats at once, as it does for a moment while the user changes chats. */
  | { kind: 'switching'; ids: readonly string[] }
  /** A new chat that Teams only creates with its first message; its id is temporary. */
  | { kind: 'preview' }
  | { kind: 'unknown' };

export interface ComposerHandle {
  /** [data-tid="chat-pane-compose-message-footer"]: the whole of Teams' own box with its buttons. */
  readonly footer: HTMLElement;
  /** The CKEditor 5 editable inside it. */
  readonly editor: HTMLElement;
}

export interface DiagnosticItem {
  name: string;
  ok: boolean;
  /** Counts and sources only: never a name, an id or message text. */
  detail: string;
}

/** The only part that knows Teams' DOM for writing messages. */
export interface TeamsPage {
  /** The chat's own box, or null when none is on screen. */
  composer(): ComposerHandle | null;
  conversation(): ConversationStatus;
  /** Id of the chat that the box itself names, on its send button; null when it names none. */
  boxChatId(footer: Element): string | null;
  /** Visible text in Teams' box, line breaks kept, "" when empty. */
  composerText(composer: ComposerHandle): string;
  /** The part of it the user wrote: without encrypted text, which "Reply" quotes into the box. */
  writtenText(composer: ComposerHandle): string;
  /** True when `code`, and nothing else, is in a code block or marked as code in Teams' box. */
  holdsCode(composer: ComposerHandle, code: string): boolean;
  hasAttachments(composer: ComposerHandle): boolean;
  /** Empties Teams' box; true when it is empty afterwards. */
  clearComposer(composer: ComposerHandle): boolean;
  diagnostics(): DiagnosticItem[];
}

export interface WireSender {
  /**
   * Puts `wire` in Teams' box and sends it as a message of chat `conversationId`. Rejects with an
   * AppError and leaves nothing sent when the chat changed, the box is missing, a file is
   * attached, or the box does not hold exactly `wire` right before the click.
   * What the user had typed in Teams' box is put back afterwards.
   */
  send(conversationId: string, wire: string): Promise<void>;
}

/** Called for events aimed at a protected host. The real target is hidden: use shadowRoot.activeElement. */
export interface ShieldHandlers {
  keydown?(event: KeyboardEvent): void;
  input?(event: Event): void;
  paste?(event: ClipboardEvent): void;
}

/**
 * Keeps the page from seeing what is typed or pasted in our own elements, and keeps Teams'
 * keyboard shortcuts from firing there.
 */
export interface InputShield {
  /** Returns the function that ends the protection. */
  protect(host: HTMLElement, handlers?: ShieldHandlers): () => void;
  destroy(): void;
}

export type BlockedAction = 'enter' | 'click' | 'schedule' | 'edit';

/** Stops Teams from sending what is in its own box while the open chat is protected. */
export interface SendGuard {
  /** Runs `action`, a click on Teams' send button, with the guard letting it through. */
  allow(action: () => void): void;
  destroy(): void;
}

export type ToastKind = 'info' | 'error';
export type ShowToast = (message: string, kind?: ToastKind) => void;

/** The bar above the box, the encrypted input that replaces Teams' box, and the key panel. */
export interface ChatBar {
  /** Called after every DOM change; cheap when nothing changed, and safe to call at any time. */
  sync(composer: ComposerHandle | null, status: ConversationStatus): void;
  destroy(): void;
}

/** Finds messages that start with the marker and shows them decrypted. */
export interface MessageReader {
  /** Looks at `root` and everything in it. Messages without the marker are not modified in any way. */
  scan(root: Element | Document): void;
  /** Tries failed messages again, for example after the user changed keys. */
  retry(): void;
  /** Called after every change of the page with the open chat; key cards and colours follow it. */
  update(chat: ConversationStatus): void;
  destroy(): void;
}
