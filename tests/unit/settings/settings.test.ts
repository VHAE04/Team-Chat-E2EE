import { describe, expect, it, vi } from 'vitest';
import type { Backend } from '../../../src/content/contracts';
import { createSettingsView } from '../../../src/content/settings';
import { AppError } from '../../../src/shared/errors';
import type { RpcResult } from '../../../src/shared/rpc';
import type { ConversationSettings, IdentityInfo } from '../../../src/shared/types';

type State = RpcResult<'state.get'>;

const identity: IdentityInfo = { spki: 'AA==', fingerprint: 'ab'.repeat(32), bits: 3072, createdAt: 1, origin: 'generated' };
const chat = (id: string, enabled = true): ConversationSettings => ({ id, title: 'A', enabled, recipients: [], updatedAt: 1 });
const preferences = { codeBlock: true };
const state = (...conversations: ConversationSettings[]): State => ({ identity, conversations, preferences });

/** A background whose answers the test gives one by one. */
function setup() {
  const requests: { resolve(value: State): void; reject(error: unknown): void }[] = [];
  const call = vi.fn(() => new Promise<State>((resolve, reject) => requests.push({ resolve, reject })));
  const wait = vi.fn<(ms: number) => Promise<void>>(async () => undefined);
  const onError = vi.fn();
  const view = createSettingsView({ call } as unknown as Backend, { onError, wait });
  const request = async (index: number) => {
    await vi.waitFor(() => expect(requests.length).toBeGreaterThan(index));
    return requests[index]!;
  };
  const answer = async (index: number, value: State) => (await request(index)).resolve(value);
  const fail = async (index: number, error: unknown = new AppError('INTERNAL')) => (await request(index)).reject(error);
  return { view, call, wait, onError, answer, fail };
}

describe('settings view', () => {
  it('knows nothing before the first answer and everything after it', async () => {
    const { view, call, answer } = setup();
    expect(call).toHaveBeenCalledExactlyOnceWith('state.get', {});
    expect([view.loaded, view.identity, view.conversation('a')]).toEqual([false, null, null]);
    const seen: boolean[] = [];
    view.subscribe(() => seen.push(view.loaded && view.conversation('a') !== null));
    await answer(0, state(chat('a')));
    await vi.waitFor(() => expect(seen).toEqual([true]));
    expect(view.identity).toEqual(identity);
    expect(view.conversation('b')).toBeNull();
  });

  it('looks up ids that are names of built-in properties safely', async () => {
    const { view, answer } = setup();
    await answer(0, state(chat('a')));
    await vi.waitFor(() => expect(view.loaded).toBe(true));
    for (const id of ['__proto__', 'constructor', 'toString']) expect(view.conversation(id)).toBeNull();
    const done = view.refresh();
    await answer(1, state(chat('__proto__')));
    await done;
    expect(view.conversation('__proto__')?.id).toBe('__proto__');
  });

  it('runs one request at a time and exactly one more for all changes meanwhile', async () => {
    const { view, call, answer } = setup();
    const done = Promise.all([view.refresh(), view.refresh(), view.refresh()]);
    await Promise.resolve();
    expect(call).toHaveBeenCalledTimes(1);
    await answer(0, state(chat('a', false)));
    await answer(1, state(chat('a', true)));
    await done;
    expect(call).toHaveBeenCalledTimes(2);
    expect(view.conversation('a')?.enabled).toBe(true);
    const next = view.refresh();
    await answer(2, state());
    await next;
    expect(call).toHaveBeenCalledTimes(3);
    expect(view.conversation('a')).toBeNull();
  });

  it('tries three times with growing pauses, then reports once and stays unloaded', async () => {
    const { view, call, wait, onError, fail } = setup();
    const listener = vi.fn();
    view.subscribe(listener);
    for (const index of [0, 1, 2]) await fail(index, new AppError('EXTENSION_RELOADED'));
    await vi.waitFor(() => expect(onError).toHaveBeenCalledExactlyOnceWith('EXTENSION_RELOADED'));
    expect(call).toHaveBeenCalledTimes(3);
    const pauses = wait.mock.calls.map(([ms]) => ms);
    expect(pauses).toHaveLength(2);
    expect(pauses[1]).toBeGreaterThan(pauses[0]!);
    expect(view.loaded).toBe(false);

    const again = view.refresh();
    for (const index of [3, 4, 5]) await fail(index);
    await again;
    expect(onError).toHaveBeenCalledOnce();
    expect(listener).not.toHaveBeenCalled();
  });

  it('loads when a later attempt succeeds, without an error', async () => {
    const { view, onError, answer, fail } = setup();
    await fail(0);
    await answer(1, state(chat('a')));
    await vi.waitFor(() => expect(view.loaded).toBe(true));
    expect(onError).not.toHaveBeenCalled();
  });

  it('keeps the last known state when a refresh fails or its answer is broken', async () => {
    const { view, onError, answer, fail } = setup();
    await answer(0, state(chat('a')));
    await vi.waitFor(() => expect(view.loaded).toBe(true));
    const listener = vi.fn();
    view.subscribe(listener);
    const done = view.refresh();
    await fail(1);
    await answer(2, { identity: null } as unknown as State);
    await fail(3);
    await done;
    expect(view.loaded).toBe(true);
    expect(view.identity).toEqual(identity);
    expect(view.conversation('a')?.enabled).toBe(true);
    expect(listener).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledOnce();
  });

  it('survives a listener that throws and one that has unsubscribed', async () => {
    const { view, onError, call, answer } = setup();
    const gone = vi.fn();
    const good = vi.fn();
    view.subscribe(() => { throw new Error('boom'); });
    view.subscribe(gone)();
    view.subscribe(good);
    await answer(0, state());
    await vi.waitFor(() => expect(good).toHaveBeenCalledOnce());
    expect(gone).not.toHaveBeenCalled();
    expect(view.loaded).toBe(true);
    expect(call).toHaveBeenCalledOnce();
    expect(onError).not.toHaveBeenCalled();
  });

  it('can refresh again after the error callback itself has thrown', async () => {
    const { view, onError, answer, fail } = setup();
    onError.mockImplementation(() => { throw new Error('boom'); });
    const done = view.refresh();
    for (const index of [0, 1, 2]) await fail(index);
    await answer(3, state(chat('a')));
    await done;
    expect(view.loaded).toBe(true);
  });

  it('sends code blocks until it knows better, and follows a change at the next refresh', async () => {
    const { view, answer } = setup();
    expect(view.preferences).toEqual({ codeBlock: true });
    await answer(0, { ...state(), preferences: { codeBlock: false } });
    await vi.waitFor(() => expect(view.loaded).toBe(true));
    expect(view.preferences).toEqual({ codeBlock: false });
    const done = view.refresh();
    await answer(1, state());
    await done;
    expect(view.preferences).toEqual({ codeBlock: true });
  });

  it('finds saved chats by name, however the name is written', async () => {
    const { view, answer } = setup();
    await answer(0, state({ ...chat('a'), title: 'Văn  An' }, { ...chat('b'), title: 'văn an' }, chat('c')));
    await vi.waitFor(() => expect(view.loaded).toBe(true));
    expect(view.titled(' VĂN AN ').map(({ id }) => id)).toEqual(['a', 'b']);
    expect(view.titled('An')).toEqual([]);
  });
});
