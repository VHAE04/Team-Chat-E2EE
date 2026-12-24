import { createHash } from 'node:crypto';
import { vi } from 'vitest';
import type { Caller } from '../../../src/background/access';
import { createHandlers } from '../../../src/background/handlers';
import { createStore, type AsyncStorage } from '../../../src/background/store';
import type { CryptoApi } from '../../../src/crypto/contract';
import { AppError } from '../../../src/shared/errors';
import { RPC_CHANNEL, type RpcMethod, type RpcParams, type RpcResponse } from '../../../src/shared/rpc';
import type { KeyPairMaterial, PublicKeyInfo, StoredIdentity } from '../../../src/shared/types';

export const CHAT = '19:a_b@unq.gbl.spaces';
export const SECRET = 'PRIVATE';

export const spkiOf = (name: string): string => Buffer.from(`spki ${name}`).toString('base64');
export const pkcs8Of = (name: string): string => Buffer.from(`${SECRET} ${name}`).toString('base64');
export const fingerprintOf = (name: string): string => createHash('sha256').update(name).digest('hex');

export const publicKey = (name: string): PublicKeyInfo => ({
  spki: spkiOf(name),
  fingerprint: fingerprintOf(name),
  bits: 3072,
});
export const keyPair = (name: string): KeyPairMaterial => ({ ...publicKey(name), pkcs8: pkcs8Of(name) });
export const identity = (name: string): StoredIdentity => ({ ...keyPair(name), createdAt: 1, origin: 'generated' });

/** Copies on the way in and out and answers late, as chrome.storage does. */
export function fakeStorage(initial: Record<string, unknown> = {}) {
  const data = new Map(Object.entries(structuredClone(initial)));
  const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 1));
  return {
    data,
    get: vi.fn<AsyncStorage['get']>(async (keys) => {
      await tick();
      return structuredClone(Object.fromEntries(keys.filter((key) => data.has(key)).map((key) => [key, data.get(key)])));
    }),
    set: vi.fn<AsyncStorage['set']>(async (items) => {
      await tick();
      for (const [key, value] of Object.entries(structuredClone(items))) data.set(key, value);
    }),
  };
}

/** Key text is a list of names: "bob,carol". Wires name the keys that open them: "text|fp,fp". */
export function fakeCrypto() {
  let generated = 0;
  return {
    readPublicKeys: vi.fn<CryptoApi['readPublicKeys']>(async (text) => {
      if (text === 'bad') throw new AppError('BAD_PEM');
      // Hands back more than it should, to show that the handlers pass on public fields only.
      return text === 'none' ? [] : text.split(',').map(keyPair);
    }),
    readKeyPair: vi.fn<CryptoApi['readKeyPair']>(async (text, publicText) => {
      if (publicText !== undefined && publicText !== text) throw new AppError('KEY_MISMATCH');
      return keyPair(text);
    }),
    generateKeyPair: vi.fn<CryptoApi['generateKeyPair']>(async () => keyPair(`generated-${++generated}`)),
    encryptText: vi.fn<CryptoApi['encryptText']>(
      async (text, keys) => `${text}|${keys.map((key) => key.fingerprint).join(',')}`,
    ),
    decryptWire: vi.fn<CryptoApi['decryptWire']>(async (wire, keys) => {
      const [text = '', allowed = ''] = wire.split('|');
      if (!keys.some((key) => allowed.includes(key.fingerprint))) throw new AppError('NOT_FOR_ME');
      return text;
    }),
    publicKeyToPem: vi.fn<CryptoApi['publicKeyToPem']>((key) => `PUBLIC PEM ${key.spki}`),
    privateKeyToPem: vi.fn<CryptoApi['privateKeyToPem']>((key) => `PRIVATE PEM ${key.pkcs8}`),
  } satisfies CryptoApi;
}

export function setup(initial: Record<string, unknown> = {}) {
  const storage = fakeStorage(initial);
  const crypto = fakeCrypto();
  const notify = vi.fn<() => void>();
  const openOptions = vi.fn<() => void | Promise<void>>();
  const clock = { time: 100 };
  const handle = createHandlers({ store: createStore(storage), crypto, now: () => clock.time, notify, openOptions });

  const raw = (method: string, params: unknown, caller: Caller = 'extension'): Promise<RpcResponse> =>
    handle({ channel: RPC_CHANNEL, method, params }, caller);

  async function call<M extends RpcMethod>(method: M, params: RpcParams<M>, caller: Caller = 'extension') {
    const response = (await raw(method, params, caller)) as RpcResponse<M>;
    if (!response.ok) throw new AppError(response.code);
    return response.value;
  }

  return { storage, crypto, notify, openOptions, clock, handle, raw, call };
}

export const fail = (code: string) => ({ ok: false, code });
