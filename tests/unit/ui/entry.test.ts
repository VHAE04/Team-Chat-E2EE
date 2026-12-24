// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { RPC_CHANNEL, STATE_CHANGED, type RpcRequest } from '../../../src/shared/rpc';
import { identity, openPage, settle, text } from './support';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

it.each([
  ['options', 'identity-fingerprint', () => import('../../../src/ui/options/index')],
  ['popup', 'popup-identity', () => import('../../../src/ui/popup/index')],
] as const)('%s starts by itself and follows the messages of the background', async (page, ref, load) => {
  let current = identity();
  const listeners: ((message: unknown) => unknown)[] = [];
  const sendMessage = vi.fn(async (request: RpcRequest) => ({
    ok: true,
    value: request.method === 'state.get' ? { identity: current, conversations: [], preferences: { codeBlock: true } } : [],
  }));
  vi.stubGlobal('chrome', {
    runtime: { id: 'x', sendMessage, onMessage: { addListener: (listener: () => unknown) => listeners.push(listener) } },
  });
  openPage(page);
  await load();
  await settle();
  expect(text(ref)).toContain('30F2 32A2');
  expect(sendMessage).toHaveBeenCalledWith({ channel: RPC_CHANNEL, method: 'state.get', params: {} });

  current = identity('f'.repeat(64));
  const before = sendMessage.mock.calls.length;
  for (const other of [null, 'text', { type: 'other' }, { channel: RPC_CHANNEL }]) listeners.forEach((listener) => listener(other));
  await settle();
  expect(sendMessage.mock.calls.length).toBe(before);

  listeners.forEach((listener) => listener({ type: STATE_CHANGED }));
  await settle();
  expect(text(ref)).toContain('FFFF FFFF');
});
