import type { RsaBits } from './constants';
import { AppError, isErrorCode, type ErrorCode } from './errors';
import type { ConversationRef, ConversationSettings, IdentityInfo, Preferences, PublicKeyInfo } from './types';

/** Everything a page of the extension or the content script can ask the background to do. */
export interface RpcMap {
  /** The user's public half, every chat's settings and the preferences, in one read. */
  'state.get': {
    params: Record<string, never>;
    result: { identity: IdentityInfo | null; conversations: ConversationSettings[]; preferences: Preferences };
  };
  'preferences.set': { params: Preferences; result: Preferences };

  /** Turning encryption on needs an identity and, except in the chat with yourself, a recipient key. */
  'conversation.setEnabled': {
    params: { conversation: ConversationRef; enabled: boolean };
    result: ConversationSettings;
  };
  /**
   * Reads one or more public keys from `text` (PEM, or K1 messages) and saves them for the chat.
   * "replace" drops the keys saved before, "add" keeps them.
   */
  'conversation.saveKeys': {
    params: { conversation: ConversationRef; text: string; mode: 'add' | 'replace' };
    result: ConversationSettings;
  };
  /** Removing the last key turns encryption off for the chat. */
  'conversation.removeKey': {
    params: { conversationId: string; fingerprint: string };
    result: ConversationSettings;
  };
  'conversation.delete': { params: { conversationId: string }; result: null };

  /** Encrypts for the chat's recipients and for the user, so the user can read their own message. */
  'message.encrypt': { params: { conversationId: string; text: string }; result: { wire: string } };
  /**
   * Decrypts with the current private key or one kept from before. `wire` may be any text with an
   * encrypted message in it, such as what the user copied out of Teams. Of several, the first is read.
   */
  'message.decrypt': { params: { wire: string }; result: { text: string } };

  /** The K1 message that shares the user's public key. */
  'publicKey.share': { params: Record<string, never>; result: { wire: string } };
  /** Reads public keys without saving them: PEM text or K1 messages. `mine` marks the user's own key. */
  'publicKey.inspect': { params: { text: string }; result: { keys: (PublicKeyInfo & { mine: boolean })[] } };
  'publicKey.exportPem': { params: Record<string, never>; result: { pem: string } };

  // The methods below handle the private key.
  'identity.generate': { params: { bits: RsaBits }; result: IdentityInfo };
  /** The public key is optional: it is derived from the private key, and checked against it when given. */
  'identity.import': { params: { privatePem: string; publicPem?: string }; result: IdentityInfo };
  /** The current private key, or an old one when `fingerprint` names it. */
  'identity.exportPrivatePem': { params: { fingerprint?: string }; result: { pem: string } };
  /** Keys replaced by a newer one, kept so older messages stay readable. */
  'identity.listOld': { params: Record<string, never>; result: IdentityInfo[] };
  'identity.deleteOld': { params: { fingerprint: string }; result: null };

  'options.open': { params: Record<string, never>; result: null };
}

export type RpcMethod = keyof RpcMap;
export type RpcParams<M extends RpcMethod> = RpcMap[M]['params'];
export type RpcResult<M extends RpcMethod> = RpcMap[M]['result'];

/** Methods only a page of the extension may call; a content script that asks gets FORBIDDEN. */
export const PRIVILEGED_METHODS: ReadonlySet<RpcMethod> = new Set<RpcMethod>([
  'preferences.set',
  'identity.generate',
  'identity.import',
  'identity.exportPrivatePem',
  'identity.listOld',
  'identity.deleteOld',
]);

export const RPC_CHANNEL = 'tce-rpc';

export interface RpcRequest<M extends RpcMethod = RpcMethod> {
  channel: typeof RPC_CHANNEL;
  method: M;
  params: RpcParams<M>;
}

export type RpcResponse<M extends RpcMethod = RpcMethod> =
  | { ok: true; value: RpcResult<M> }
  | { ok: false; code: ErrorCode };

/** Sent by the background to every Teams tab and extension page after anything stored has changed. */
export const STATE_CHANGED = 'tce-state-changed';

/** Calls the background. Rejects with an AppError, never with anything else. */
export async function callBackground<M extends RpcMethod>(method: M, params: RpcParams<M>): Promise<RpcResult<M>> {
  // After the extension is updated or reloaded, a content script already on the page loses its runtime.
  if (!globalThis.chrome?.runtime?.id) throw new AppError('EXTENSION_RELOADED');
  const request: RpcRequest<M> = { channel: RPC_CHANNEL, method, params };
  let response: RpcResponse<M> | undefined;
  try {
    response = (await chrome.runtime.sendMessage(request)) as RpcResponse<M> | undefined;
  } catch (error) {
    const reloaded = error instanceof Error && /context invalidated/i.test(error.message);
    throw new AppError(reloaded ? 'EXTENSION_RELOADED' : 'INTERNAL');
  }
  if (response?.ok === true) return response.value;
  throw new AppError(isErrorCode(response?.code) ? response.code : 'INTERNAL');
}
