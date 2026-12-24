import { base64ToBytes } from '../shared/base64';
import {
  DEFAULT_PREFERENCES,
  type ConversationSettings,
  type IdentityInfo,
  type Preferences,
  type PublicKeyInfo,
  type RecipientKey,
  type StoredIdentity,
} from '../shared/types';

/** The part of chrome.storage.local the store needs. `set` must write all items or none. */
export interface AsyncStorage {
  get(keys: string[]): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
}

/** Conversations are a Map because their ids come from a web page and may be "__proto__". */
export interface StoredState {
  readonly identity: StoredIdentity | null;
  readonly oldIdentities: readonly StoredIdentity[];
  readonly conversations: ReadonlyMap<string, ConversationSettings>;
  readonly preferences: Preferences;
}

export interface Change<T> {
  /** The parts to replace. Leave it out, or empty, when nothing changes. */
  write?: Partial<StoredState>;
  result: T;
}

export interface Store {
  /** Sees every change that was requested before it. */
  read(): Promise<StoredState>;
  /**
   * Runs `change` on the current state with no other change in between, then stores what it returns.
   * When `change` throws, nothing is stored.
   */
  update<T>(change: (state: StoredState) => Change<T>): Promise<{ changed: boolean; result: T }>;
}

const KEYS = ['identity', 'oldIdentities', 'conversations', 'preferences'] satisfies (keyof StoredState)[];

const FINGERPRINT = /^[0-9a-f]{64}$/;

export function isFingerprint(value: unknown): value is string {
  return typeof value === 'string' && FINGERPRINT.test(value);
}

type Fields = Record<string, unknown>;

export function isRecord(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isKeyData(value: unknown): value is string {
  return typeof value === 'string' && value !== '' && base64ToBytes(value) !== null;
}

function timestamp(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function readPublicKey(value: Fields): PublicKeyInfo | null {
  const { spki, fingerprint, bits } = value;
  if (!isKeyData(spki) || !isFingerprint(fingerprint)) return null;
  if (typeof bits !== 'number' || !Number.isInteger(bits) || bits <= 0) return null;
  return { spki, fingerprint, bits };
}

function readIdentity(value: unknown): StoredIdentity | null {
  if (!isRecord(value)) return null;
  const key = readPublicKey(value);
  if (!key || !isKeyData(value.pkcs8)) return null;
  // A usable private key is worth keeping even when the facts about it are lost.
  const origin: IdentityInfo['origin'] = value.origin === 'generated' ? 'generated' : 'imported';
  return { ...key, pkcs8: value.pkcs8, createdAt: timestamp(value.createdAt), origin };
}

function readRecipient(value: unknown): RecipientKey | null {
  const key = isRecord(value) ? readPublicKey(value) : null;
  return key && { ...key, addedAt: timestamp((value as Fields).addedAt) };
}

function readList<T>(value: unknown, readItem: (item: unknown) => T | null): T[] {
  return Array.isArray(value) ? value.map(readItem).filter((item): item is T => item !== null) : [];
}

function readConversation(id: string, value: unknown): ConversationSettings | null {
  if (!isRecord(value) || id === '' || value.id !== id || typeof value.enabled !== 'boolean') return null;
  return {
    id,
    title: typeof value.title === 'string' ? value.title : '',
    // Stays on even when every key was damaged: then sending fails, instead of going out unencrypted.
    enabled: value.enabled,
    recipients: readList(value.recipients, readRecipient),
    updatedAt: timestamp(value.updatedAt),
  };
}

function readPreferences(value: unknown): Preferences {
  const codeBlock = isRecord(value) ? value.codeBlock : undefined;
  return { codeBlock: typeof codeBlock === 'boolean' ? codeBlock : DEFAULT_PREFERENCES.codeBlock };
}

function readState(raw: Fields): StoredState {
  const conversations = new Map<string, ConversationSettings>();
  if (isRecord(raw.conversations)) {
    for (const [id, value] of Object.entries(raw.conversations)) {
      const conversation = readConversation(id, value);
      if (conversation) conversations.set(id, conversation);
    }
  }
  return {
    identity: readIdentity(raw.identity),
    oldIdentities: readList(raw.oldIdentities, readIdentity),
    conversations,
    preferences: readPreferences(raw.preferences),
  };
}

function toItems(write: Partial<StoredState>): Fields {
  const items: Fields = {};
  if (write.identity !== undefined) items.identity = write.identity;
  if (write.oldIdentities !== undefined) items.oldIdentities = write.oldIdentities;
  if (write.preferences !== undefined) items.preferences = write.preferences;
  // Object.fromEntries defines own properties, so "__proto__" does not reach the prototype.
  if (write.conversations !== undefined) items.conversations = Object.fromEntries(write.conversations);
  return items;
}

export function createStore(storage: AsyncStorage): Store {
  let last: Promise<unknown> = Promise.resolve();

  function enqueue<T>(job: () => Promise<T>): Promise<T> {
    const run = last.then(job);
    last = run.catch(() => undefined);
    return run;
  }

  const load = async (): Promise<StoredState> => readState(await storage.get([...KEYS]));

  return {
    read: () => enqueue(load),
    update: (change) =>
      enqueue(async () => {
        const { write = {}, result } = change(await load());
        const items = toItems(write);
        const changed = Object.keys(items).length > 0;
        // One call for all parts: a key moving to the old list must never be in neither place.
        if (changed) await storage.set(items);
        return { changed, result };
      }),
  };
}
