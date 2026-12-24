import type { CryptoApi } from '../crypto/contract';
import { MAX_RECIPIENTS, MAX_WIRE_CHARS, SELF_CHAT_ID } from '../shared/constants';
import { AppError, errorCodeOf } from '../shared/errors';
import { PRIVILEGED_METHODS, RPC_CHANNEL, type RpcMethod, type RpcResponse, type RpcResult } from '../shared/rpc';
import type {
  ConversationRef,
  ConversationSettings,
  IdentityInfo,
  KeyPairMaterial,
  PublicKeyInfo,
  RecipientKey,
  StoredIdentity,
} from '../shared/types';
import { publicKeyWire } from '../shared/wire';
import type { Caller } from './access';
import {
  bitsParam,
  booleanParam,
  conversationIdParam,
  conversationParam,
  fingerprintParam,
  keyTextParam,
  MAX_MESSAGE_CHARS,
  MAX_WIRE_INPUT_CHARS,
  modeParam,
  optionalKeyTextParam,
  textParam,
} from './params';
import { isRecord, type Change, type Store, type StoredState } from './store';

export interface HandlerDeps {
  store: Store;
  crypto: CryptoApi;
  now(): number;
  /** Tells the pages that something stored has changed. */
  notify(): void;
  openOptions(): void | Promise<void>;
}

/** Answers one RPC. Never rejects. */
export type Handle = (request: unknown, caller: Caller) => Promise<RpcResponse>;

type Methods = { [M in RpcMethod]: (params: Record<string, unknown>) => Promise<RpcResult<M>> };

/** True for messages meant for us, also when the rest of them is malformed. */
export function isRpcRequest(message: unknown): message is { channel: typeof RPC_CHANNEL } {
  return isRecord(message) && message.channel === RPC_CHANNEL;
}

// These two name every field on purpose: a spread would let a private key through.
function publicInfo({ spki, fingerprint, bits }: PublicKeyInfo): PublicKeyInfo {
  return { spki, fingerprint, bits };
}

function identityInfo(identity: StoredIdentity): IdentityInfo {
  return { ...publicInfo(identity), createdAt: identity.createdAt, origin: identity.origin };
}

function requireIdentity({ identity }: StoredState): StoredIdentity {
  if (!identity) throw new AppError('NO_IDENTITY');
  return identity;
}

function requireRecipients(id: string, recipients: readonly RecipientKey[]): void {
  if (recipients.length === 0 && id !== SELF_CHAT_ID) throw new AppError('NO_RECIPIENT');
}

function uniqueKeys<T extends PublicKeyInfo>(keys: readonly T[]): T[] {
  const seen = new Set<string>();
  return keys.filter(({ fingerprint }) => !seen.has(fingerprint) && seen.add(fingerprint));
}

function emptyConversation(id: string): ConversationSettings {
  return { id, title: '', enabled: false, recipients: [], updatedAt: 0 };
}

export function createHandlers({ store, crypto, now, notify, openOptions }: HandlerDeps): Handle {
  async function update<T>(change: (state: StoredState) => Change<T>): Promise<T> {
    const { changed, result } = await store.update(change);
    if (changed) {
      try {
        notify();
      } catch {
        // The change is stored, so the call has succeeded.
      }
    }
    return result;
  }

  /** Applies `edit` to one chat, which starts empty when it is not stored yet. */
  function updateConversation(
    ref: ConversationRef,
    edit: (current: ConversationSettings, state: StoredState) => Partial<ConversationSettings>,
  ): Promise<ConversationSettings> {
    return update((state) => {
      const current = state.conversations.get(ref.id) ?? emptyConversation(ref.id);
      const next = { ...current, ...edit(current, state) };
      const edited = next.enabled !== current.enabled || next.recipients !== current.recipients;
      const renamed = state.conversations.has(ref.id) && ref.title !== '' && ref.title !== current.title;
      if (ref.title !== '') next.title = ref.title;
      if (!edited && !renamed) return { result: next };
      next.updatedAt = now();
      return { write: { conversations: new Map(state.conversations).set(ref.id, next) }, result: next };
    });
  }

  /** Makes `key` the current identity. The one it replaces is kept, so older messages stay readable. */
  function installIdentity(key: KeyPairMaterial, origin: IdentityInfo['origin']): Promise<IdentityInfo> {
    return update(({ identity: current, oldIdentities }) => {
      if (current?.fingerprint === key.fingerprint) return { result: identityInfo(current) };
      const known = oldIdentities.find((old) => old.fingerprint === key.fingerprint);
      const next = known ?? { ...publicInfo(key), pkcs8: key.pkcs8, createdAt: now(), origin };
      const others = oldIdentities.filter((old) => old.fingerprint !== key.fingerprint);
      return {
        write: { identity: next, oldIdentities: uniqueKeys(current ? [current, ...others] : others) },
        result: identityInfo(next),
      };
    });
  }

  const methods: Methods = {
    'state.get': async () => {
      const { identity, conversations, preferences } = await store.read();
      return { identity: identity && identityInfo(identity), conversations: [...conversations.values()], preferences };
    },

    'preferences.set': async (params) => {
      const preferences = { codeBlock: booleanParam(params.codeBlock) };
      return update((state) =>
        state.preferences.codeBlock === preferences.codeBlock
          ? { result: preferences }
          : { write: { preferences }, result: preferences },
      );
    },

    'conversation.setEnabled': async (params) => {
      const ref = conversationParam(params.conversation);
      const enabled = booleanParam(params.enabled);
      return updateConversation(ref, (current, state) => {
        if (enabled) {
          requireIdentity(state);
          requireRecipients(ref.id, current.recipients);
        }
        return { enabled };
      });
    },

    'conversation.saveKeys': async (params) => {
      const ref = conversationParam(params.conversation);
      const mode = modeParam(params.mode);
      const keys = await crypto.readPublicKeys(keyTextParam(params.text));
      if (keys.length === 0) throw new AppError('BAD_PEM');
      return updateConversation(ref, ({ recipients: saved }) => {
        const addedAt = now();
        const given = keys.map(
          (key) => saved.find((old) => old.fingerprint === key.fingerprint) ?? { ...publicInfo(key), addedAt },
        );
        const recipients = uniqueKeys(mode === 'add' ? [...saved, ...given] : given);
        if (recipients.length > MAX_RECIPIENTS) throw new AppError('TOO_MANY_KEYS');
        const same = recipients.length === saved.length && recipients.every((key, i) => key === saved[i]);
        return same ? {} : { recipients };
      });
    },

    'conversation.removeKey': async (params) => {
      const id = conversationIdParam(params.conversationId);
      const fingerprint = fingerprintParam(params.fingerprint);
      return updateConversation({ id, title: '' }, (current) => {
        const recipients = current.recipients.filter((key) => key.fingerprint !== fingerprint);
        if (recipients.length === current.recipients.length) return {};
        const usable = recipients.length > 0 || id === SELF_CHAT_ID;
        return { recipients, enabled: current.enabled && usable };
      });
    },

    'conversation.delete': async (params) => {
      const id = conversationIdParam(params.conversationId);
      return update((state) => {
        const conversations = new Map(state.conversations);
        return conversations.delete(id) ? { write: { conversations }, result: null } : { result: null };
      });
    },

    'message.encrypt': async (params) => {
      const id = conversationIdParam(params.conversationId);
      const text = textParam(params.text, MAX_MESSAGE_CHARS);
      if (text.trim() === '') throw new AppError('EMPTY');
      const state = await store.read();
      const identity = requireIdentity(state);
      const recipients = state.conversations.get(id)?.recipients ?? [];
      requireRecipients(id, recipients);
      const wire = await crypto.encryptText(text, uniqueKeys([...recipients, identity].map(publicInfo)));
      if (wire.length > MAX_WIRE_CHARS) throw new AppError('TOO_LONG');
      return { wire };
    },

    'message.decrypt': async (params) => {
      const wire = textParam(params.wire, MAX_WIRE_INPUT_CHARS);
      const { identity, oldIdentities } = await store.read();
      const keys = identity ? [identity, ...oldIdentities] : oldIdentities;
      if (keys.length === 0) throw new AppError('NO_IDENTITY');
      return { text: await crypto.decryptWire(wire, keys) };
    },

    'publicKey.share': async () => ({ wire: publicKeyWire(requireIdentity(await store.read()).spki) }),

    'publicKey.inspect': async (params) => {
      const keys = await crypto.readPublicKeys(keyTextParam(params.text));
      const { identity, oldIdentities } = await store.read();
      const own = new Set([identity, ...oldIdentities].map((key) => key?.fingerprint));
      return { keys: uniqueKeys(keys).map((key) => ({ ...publicInfo(key), mine: own.has(key.fingerprint) })) };
    },

    'publicKey.exportPem': async () => ({
      pem: crypto.publicKeyToPem(publicInfo(requireIdentity(await store.read()))),
    }),

    'identity.generate': async (params) =>
      installIdentity(await crypto.generateKeyPair(bitsParam(params.bits)), 'generated'),

    'identity.import': async (params) => {
      const privatePem = keyTextParam(params.privatePem);
      const publicPem = optionalKeyTextParam(params.publicPem);
      return installIdentity(await crypto.readKeyPair(privatePem, publicPem), 'imported');
    },

    'identity.exportPrivatePem': async (params) => {
      const state = await store.read();
      if (params.fingerprint === undefined) return { pem: crypto.privateKeyToPem(requireIdentity(state)) };
      const fingerprint = fingerprintParam(params.fingerprint);
      const key = [state.identity, ...state.oldIdentities].find((own) => own?.fingerprint === fingerprint);
      if (!key) throw new AppError('BAD_REQUEST');
      return { pem: crypto.privateKeyToPem(key) };
    },

    'identity.listOld': async () => (await store.read()).oldIdentities.map(identityInfo),

    'identity.deleteOld': async (params) => {
      const fingerprint = fingerprintParam(params.fingerprint);
      return update(({ oldIdentities: old }) => {
        const oldIdentities = old.filter((key) => key.fingerprint !== fingerprint);
        return oldIdentities.length === old.length ? { result: null } : { write: { oldIdentities }, result: null };
      });
    },

    'options.open': async () => {
      await openOptions();
      return null;
    },
  };

  const isMethod = (name: unknown): name is RpcMethod => typeof name === 'string' && Object.hasOwn(methods, name);

  return async (request, caller) => {
    try {
      if (!isRpcRequest(request)) throw new AppError('BAD_REQUEST');
      const { method, params } = request as { method?: unknown; params?: unknown };
      if (!isMethod(method)) throw new AppError('BAD_REQUEST');
      if (caller !== 'extension' && PRIVILEGED_METHODS.has(method)) throw new AppError('FORBIDDEN');
      if (!isRecord(params)) throw new AppError('BAD_REQUEST');
      return { ok: true, value: await methods[method](params) };
    } catch (error) {
      return { ok: false, code: errorCodeOf(error) };
    }
  };
}
