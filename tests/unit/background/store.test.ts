import { describe, expect, it } from 'vitest';
import { createStore } from '../../../src/background/store';
import type { ConversationSettings } from '../../../src/shared/types';
import { fakeStorage, identity, publicKey } from './support';

const chat = (id: string, more: Partial<ConversationSettings> = {}): ConversationSettings => ({
  id,
  title: 'T',
  enabled: false,
  recipients: [],
  updatedAt: 1,
  ...more,
});

describe('reading', () => {
  it('starts empty', async () => {
    expect(await createStore(fakeStorage()).read()).toEqual({
      identity: null,
      oldIdentities: [],
      conversations: new Map(),
      preferences: { codeBlock: true },
    });
  });

  it('returns what was stored', async () => {
    const recipients = [{ ...publicKey('bob'), addedAt: 5 }];
    const store = createStore(
      fakeStorage({
        identity: identity('me'),
        oldIdentities: [identity('old')],
        conversations: { a: chat('a', { enabled: true, recipients }) },
      }),
    );
    const state = await store.read();
    expect(state.identity).toEqual(identity('me'));
    expect(state.oldIdentities).toEqual([identity('old')]);
    expect(state.conversations.get('a')).toEqual(chat('a', { enabled: true, recipients }));
  });

  it('returns the stored preferences', async () => {
    for (const codeBlock of [true, false]) {
      const store = createStore(fakeStorage({ preferences: { codeBlock, unknown: 1 } }));
      expect((await store.read()).preferences).toEqual({ codeBlock });
    }
  });

  it.each([[null], ['x'], [[false]], [{}], [{ codeBlock: 'false' }], [{ codeBlock: null }], [{ codeBlock: 0 }]])(
    'takes the defaults for damaged preferences and keeps everything else: %j',
    async (preferences) => {
      const state = await createStore(fakeStorage({ identity: identity('me'), preferences })).read();
      expect(state.preferences).toEqual({ codeBlock: true });
      expect(state.identity).toEqual(identity('me'));
    },
  );

  it.each([
    ['text', 'x'],
    ['no private key', { ...identity('me'), pkcs8: undefined }],
    ['a private key that is not base64', { ...identity('me'), pkcs8: '***' }],
    ['an empty public key', { ...identity('me'), spki: '' }],
    ['a bad fingerprint', { ...identity('me'), fingerprint: 'zz' }],
    ['a bad size', { ...identity('me'), bits: '3072' }],
  ])('drops a damaged identity: %s', async (_name, damaged) => {
    const store = createStore(fakeStorage({ identity: damaged, oldIdentities: [damaged, identity('old')] }));
    const state = await store.read();
    expect(state.identity).toBeNull();
    expect(state.oldIdentities).toEqual([identity('old')]);
  });

  it('keeps a usable private key whose other facts are damaged', async () => {
    const store = createStore(fakeStorage({ identity: { ...identity('me'), createdAt: 'x', origin: 7 } }));
    expect((await store.read()).identity).toEqual({ ...identity('me'), createdAt: 0, origin: 'imported' });
  });

  it('drops damaged chats and damaged keys, and keeps the rest', async () => {
    const bob = { ...publicKey('bob'), addedAt: 5 };
    const store = createStore(
      fakeStorage({
        conversations: {
          good: chat('good', { recipients: [bob, null, { ...bob, spki: 1 }] as never }),
          moved: chat('other'),
          text: 'x',
          nothing: null,
          flag: { ...chat('flag'), enabled: 'yes' },
        },
      }),
    );
    expect([...(await store.read()).conversations.values()]).toEqual([chat('good', { recipients: [bob] })]);
  });

  it('keeps encryption on when all keys of a chat are damaged, so nothing goes out in the clear', async () => {
    const store = createStore(fakeStorage({ conversations: { a: { id: 'a', enabled: true, recipients: 'x' } } }));
    expect((await store.read()).conversations.get('a')).toMatchObject({ enabled: true, recipients: [] });
  });

  it.each([[[]], ['x'], [null], [3]])('survives a damaged collection: %j', async (damaged) => {
    const store = createStore(fakeStorage({ conversations: damaged, oldIdentities: { 0: identity('x') } }));
    const state = await store.read();
    expect(state.conversations.size).toBe(0);
    expect(state.oldIdentities).toEqual([]);
  });
});

describe('changing', () => {
  const add = (id: string) => (state: { conversations: ReadonlyMap<string, ConversationSettings> }) => ({
    write: { conversations: new Map(state.conversations).set(id, chat(id)) },
    result: id,
  });

  it('loses nothing when changes are requested at the same time', async () => {
    const store = createStore(fakeStorage());
    const ids = Array.from({ length: 10 }, (_, i) => `chat-${i}`);
    await Promise.all(ids.map((id) => store.update(add(id))));
    expect([...(await store.read()).conversations.keys()]).toEqual(ids);
  });

  it('lets a read see the changes requested before it', async () => {
    const store = createStore(fakeStorage());
    const change = store.update(add('a'));
    expect((await store.read()).conversations.has('a')).toBe(true);
    await change;
  });

  it('goes on after a change that throws and after a write that fails', async () => {
    const storage = fakeStorage();
    const store = createStore(storage);
    storage.set.mockRejectedValueOnce(new Error('quota'));
    const results = await Promise.allSettled([
      store.update(add('lost')),
      store.update(() => {
        throw new Error('no');
      }),
      store.update(add('kept')),
    ]);
    expect(results.map((result) => result.status)).toEqual(['rejected', 'rejected', 'fulfilled']);
    expect([...(await store.read()).conversations.keys()]).toEqual(['kept']);
  });

  it('fails instead of starting empty when storage cannot be read', async () => {
    const storage = fakeStorage({ identity: identity('me') });
    storage.get.mockRejectedValueOnce(new Error('io'));
    await expect(createStore(storage).update(add('a'))).rejects.toThrow('io');
    expect(storage.set).not.toHaveBeenCalled();
  });

  it('writes nothing when nothing changes, and reports it', async () => {
    const storage = fakeStorage();
    const store = createStore(storage);
    expect(await store.update(() => ({ result: 1 }))).toEqual({ changed: false, result: 1 });
    expect(storage.set).not.toHaveBeenCalled();
    expect(await store.update(add('a'))).toEqual({ changed: true, result: 'a' });
  });

  it('writes the parts of one change in a single call and leaves the others alone', async () => {
    const storage = fakeStorage({ conversations: { a: chat('a') } });
    await createStore(storage).update(() => ({
      write: { identity: identity('new'), oldIdentities: [identity('old')] },
      result: null,
    }));
    expect(storage.set.mock.calls).toEqual([[{ identity: identity('new'), oldIdentities: [identity('old')] }]]);
  });

  it.each(['__proto__', 'constructor', 'toString'])('treats the id %s like any other', async (id) => {
    const store = createStore(fakeStorage());
    expect((await store.read()).conversations.get(id)).toBeUndefined();
    await store.update(add('a'));
    await store.update(add(id));
    const { conversations } = await store.read();
    expect([...conversations.keys()]).toEqual(['a', id]);
    expect(conversations.get(id)).toEqual(chat(id));
    expect(({} as Record<string, unknown>).enabled).toBeUndefined();
  });
});
