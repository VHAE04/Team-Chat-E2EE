import { describe, expect, it } from 'vitest';
import { MAX_RECIPIENTS, MAX_WIRE_CHARS, PREVIEW_CHAT_PREFIX, SELF_CHAT_ID } from '../../../src/shared/constants';
import { AppError } from '../../../src/shared/errors';
import { PRIVILEGED_METHODS, type RpcMethod } from '../../../src/shared/rpc';
import type { ConversationSettings } from '../../../src/shared/types';
import { CHAT, fail, fingerprintOf, identity, pkcs8Of, publicKey, SECRET, setup, spkiOf } from './support';

const names = (settings: ConversationSettings) => settings.recipients.map((key) => key.fingerprint);
const fps = (...keys: string[]) => keys.map(fingerprintOf);
const ref = (id = CHAT, title = 'Bob') => ({ id, title });
const me = { identity: identity('me') };
const withKeys = (id: string, enabled: boolean, ...keys: string[]) => ({
  conversations: {
    [id]: { ...ref(id), enabled, recipients: keys.map((k) => ({ ...publicKey(k), addedAt: 1 })), updatedAt: 1 },
  },
});
const ready = { ...me, ...withKeys(CHAT, true, 'bob') };

describe('requests', () => {
  it.each(['nothing.here', 'constructor', '__proto__', 7, undefined])('refuses the method %s', async (method) => {
    expect(await setup().raw(method as string, {})).toEqual(fail('BAD_REQUEST'));
  });

  it.each([undefined, null, [], 'x'])('refuses params %j', async (params) => {
    expect(await setup().raw('state.get', params)).toEqual(fail('BAD_REQUEST'));
  });

  it.each([null, 'x', {}, { channel: 'other', method: 'state.get', params: {} }])('refuses %j', async (request) => {
    expect(await setup().handle(request, 'extension')).toEqual(fail('BAD_REQUEST'));
  });

  const id = CHAT;
  const long = 'x'.repeat(200_001);
  const conversation = ref();
  it.each<[RpcMethod, Record<string, unknown>]>([
    ['conversation.setEnabled', { conversation, enabled: 'true' }],
    ['conversation.setEnabled', { conversation: null, enabled: false }],
    ['conversation.setEnabled', { conversation: { id }, enabled: false }],
    ['conversation.setEnabled', { conversation: ref(''), enabled: false }],
    ['conversation.setEnabled', { conversation: ref('x'.repeat(501)), enabled: false }],
    ['conversation.setEnabled', { conversation: ref(`${PREVIEW_CHAT_PREFIX}1`), enabled: true }],
    ['conversation.saveKeys', { conversation, text: 'bob', mode: 'merge' }],
    ['conversation.saveKeys', { conversation, text: 5, mode: 'add' }],
    ['conversation.saveKeys', { conversation, text: long, mode: 'add' }],
    ['conversation.saveKeys', { conversation: ref(`${PREVIEW_CHAT_PREFIX}1`), text: 'bob', mode: 'add' }],
    ['conversation.removeKey', { conversationId: id, fingerprint: 'x' }],
    ['conversation.removeKey', { conversationId: 1, fingerprint: fingerprintOf('bob') }],
    ['conversation.delete', {}],
    ['message.encrypt', { conversationId: id, text: 'x'.repeat(100_001) }],
    ['message.encrypt', { conversationId: id }],
    ['message.encrypt', { conversationId: `${PREVIEW_CHAT_PREFIX}1`, text: 'hi' }],
    ['message.decrypt', { wire: long }],
    ['message.decrypt', { wire: {} }],
    ['publicKey.inspect', { text: long }],
    ['preferences.set', {}],
    ['preferences.set', { codeBlock: 'false' }],
    ['preferences.set', { codeBlock: null }],
    ['preferences.set', { codeBlock: 0 }],
    ['identity.generate', { bits: 1024 }],
    ['identity.generate', { bits: '2048' }],
    ['identity.import', { privatePem: 1 }],
    ['identity.import', { privatePem: 'a', publicPem: 1 }],
    ['identity.import', { privatePem: long }],
    ['identity.deleteOld', { fingerprint: 'x' }],
    ['identity.exportPrivatePem', { fingerprint: 'x' }],
    ['identity.exportPrivatePem', { fingerprint: '' }],
    ['identity.exportPrivatePem', { fingerprint: null }],
    ['identity.exportPrivatePem', { fingerprint: fingerprintOf('me').toUpperCase() }],
    ['identity.exportPrivatePem', { fingerprint: [fingerprintOf('me')] }],
    // Well formed, but the key of somebody else.
    ['identity.exportPrivatePem', { fingerprint: fingerprintOf('bob') }],
  ])('refuses bad parameters of %s (%#) and stores nothing', async (method, params) => {
    const { raw, storage, notify } = setup(ready);
    expect(await raw(method, params)).toEqual(fail('BAD_REQUEST'));
    expect(storage.set).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it.each([...PRIVILEGED_METHODS])('refuses %s from Teams', async (method) => {
    const { raw, storage, crypto } = setup({ ...me, oldIdentities: [identity('old')] });
    const params = { codeBlock: false, bits: 2048, privatePem: 'x', fingerprint: fingerprintOf('old') };
    expect(await raw(method, params, 'teams')).toEqual(fail('FORBIDDEN'));
    expect(storage.set).not.toHaveBeenCalled();
    expect(crypto.privateKeyToPem).not.toHaveBeenCalled();
  });

  it('hides the details of an unexpected error', async () => {
    const { raw, crypto, storage } = setup(ready);
    crypto.encryptText.mockRejectedValueOnce(new Error('secret detail'));
    expect(await raw('message.encrypt', { conversationId: CHAT, text: 'hi' })).toEqual(fail('INTERNAL'));
    storage.get.mockRejectedValueOnce(new Error('secret detail'));
    expect(await raw('state.get', {})).toEqual(fail('INTERNAL'));
  });

  it('reports a failed write, without telling anyone that something changed', async () => {
    const { raw, storage, notify } = setup(ready);
    storage.set.mockRejectedValueOnce(new Error('quota'));
    expect(await raw('conversation.delete', { conversationId: CHAT })).toEqual(fail('INTERNAL'));
    expect(notify).not.toHaveBeenCalled();
  });

  it('succeeds when only the notification fails', async () => {
    const { call, notify } = setup(ready);
    notify.mockImplementation(() => {
      throw new Error('no pages');
    });
    expect(await call('conversation.delete', { conversationId: CHAT })).toBeNull();
  });
});

describe('conversation.setEnabled', () => {
  it('needs an identity, then a key, and stores nothing without them', async () => {
    const without = setup(withKeys(CHAT, false, 'bob'));
    const params = { conversation: ref(), enabled: true };
    expect(await without.raw('conversation.setEnabled', params, 'teams')).toEqual(fail('NO_IDENTITY'));
    const { raw, storage } = setup(me);
    expect(await raw('conversation.setEnabled', params, 'teams')).toEqual(fail('NO_RECIPIENT'));
    expect(storage.set).not.toHaveBeenCalled();
  });

  it('turns on and off, and tells the pages', async () => {
    const { call, notify, clock } = setup({ ...me, ...withKeys(CHAT, false, 'bob') });
    clock.time = 200;
    const on = await call('conversation.setEnabled', { conversation: ref(), enabled: true }, 'teams');
    expect(on).toMatchObject({ id: CHAT, enabled: true, updatedAt: 200 });
    expect((await call('state.get', {})).conversations).toEqual([on]);
    expect(notify).toHaveBeenCalledTimes(1);
    const off = await call('conversation.setEnabled', { conversation: ref(), enabled: false }, 'teams');
    expect(off.enabled).toBe(false);
    expect(names(off)).toEqual(fps('bob'));
    expect((await call('state.get', {})).conversations).toEqual([off]);
    expect(notify).toHaveBeenCalledTimes(2);
  });

  it('turns on without a key in the chat with yourself, but not without an identity', async () => {
    const params = { conversation: ref(SELF_CHAT_ID), enabled: true };
    expect((await setup(me).call('conversation.setEnabled', params)).enabled).toBe(true);
    expect(await setup().raw('conversation.setEnabled', params)).toEqual(fail('NO_IDENTITY'));
  });

  it('turns off a chat that is not stored, without an identity', async () => {
    const result = await setup().call('conversation.setEnabled', { conversation: ref(), enabled: false });
    expect(result).toMatchObject({ ...ref(), enabled: false, recipients: [] });
  });

  it('turns off a chat that lost its identity and keys', async () => {
    const { call } = setup(withKeys(CHAT, true));
    await call('conversation.setEnabled', { conversation: ref(), enabled: false });
    expect((await call('state.get', {})).conversations[0]?.enabled).toBe(false);
  });

  it('stores a newer title, cut to 200 characters, and keeps the old one when the new one is empty', async () => {
    const { call, notify } = setup(ready);
    const title = async (value: string) =>
      (await call('conversation.setEnabled', { conversation: ref(CHAT, value), enabled: true })).title;
    expect(await title('Bobby')).toBe('Bobby');
    expect((await call('state.get', {})).conversations[0]?.title).toBe('Bobby');
    expect(notify).toHaveBeenCalledTimes(1);
    expect(await title('  ')).toBe('Bobby');
    expect(notify).toHaveBeenCalledTimes(1);
    expect(await title('y'.repeat(300))).toBe('y'.repeat(200));
    expect(await title(`${'y'.repeat(199)}😀`)).toBe('y'.repeat(199));
  });

  it.each(['__proto__', 'constructor'])('handles the id %s like any other', async (id) => {
    const { call, raw } = setup(me);
    expect(await raw('conversation.setEnabled', { conversation: ref(id), enabled: true })).toEqual(fail('NO_RECIPIENT'));
    await call('conversation.saveKeys', { conversation: ref(id), text: 'bob', mode: 'replace' });
    await call('conversation.setEnabled', { conversation: ref(id), enabled: true });
    expect((await call('state.get', {})).conversations).toMatchObject([{ id, enabled: true }]);
    expect(await raw('message.encrypt', { conversationId: CHAT, text: 'hi' })).toEqual(fail('NO_RECIPIENT'));
  });
});

describe('conversation.saveKeys', () => {
  it('saves keys for a new chat and leaves encryption off', async () => {
    const { call, notify } = setup(me);
    const saved = await call('conversation.saveKeys', { conversation: ref(), text: 'bob,bob', mode: 'replace' }, 'teams');
    expect(saved).toEqual({
      ...ref(),
      enabled: false,
      recipients: [{ ...publicKey('bob'), addedAt: 100 }],
      updatedAt: 100,
    });
    expect((await call('state.get', {})).conversations).toEqual([saved]);
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('replaces or merges, and leaves the switch as it is', async () => {
    const { call } = setup(ready);
    const merged = await call('conversation.saveKeys', { conversation: ref(), text: 'bob,carol', mode: 'add' });
    expect(names(merged)).toEqual(fps('bob', 'carol'));
    expect(merged.recipients.map((key) => key.addedAt)).toEqual([1, 100]);
    expect(merged.enabled).toBe(true);
    const replaced = await call('conversation.saveKeys', { conversation: ref(), text: 'dave', mode: 'replace' });
    expect(names(replaced)).toEqual(fps('dave'));
  });

  it("accepts the user's own public key", async () => {
    const saved = await setup(me).call('conversation.saveKeys', { conversation: ref(), text: 'me', mode: 'add' });
    expect(names(saved)).toEqual(fps('me'));
  });

  it('refuses more keys than allowed and keeps the old ones', async () => {
    const { call, raw } = setup(ready);
    const many = Array.from({ length: MAX_RECIPIENTS }, (_, i) => `k${i}`).join(',');
    const save = (mode: string, text: string) => raw('conversation.saveKeys', { conversation: ref(), text, mode });
    expect(await save('add', many)).toEqual(fail('TOO_MANY_KEYS'));
    expect(await save('replace', `${many},more`)).toEqual(fail('TOO_MANY_KEYS'));
    expect(names((await call('state.get', {})).conversations[0]!)).toEqual(fps('bob'));
    expect(await save('replace', many)).toMatchObject({ ok: true });
  });

  it.each(['bad', 'none', '  '])('answers BAD_PEM for %j and keeps the old keys', async (text) => {
    const { raw, storage } = setup(ready);
    expect(await raw('conversation.saveKeys', { conversation: ref(), text, mode: 'replace' })).toEqual(fail('BAD_PEM'));
    expect(storage.set).not.toHaveBeenCalled();
  });

  it('keeps every key when several are added at the same time', async () => {
    const { call } = setup(me);
    const keys = ['a', 'b', 'c', 'd'];
    await Promise.all(keys.map((text) => call('conversation.saveKeys', { conversation: ref(), text, mode: 'add' })));
    expect(names((await call('state.get', {})).conversations[0]!).sort()).toEqual(fps(...keys).sort());
  });
});

describe('conversation.removeKey and delete', () => {
  it('turns encryption off with the last key only', async () => {
    const { call, notify } = setup({ ...me, ...withKeys(CHAT, true, 'bob', 'carol') });
    const remove = (key: string) =>
      call('conversation.removeKey', { conversationId: CHAT, fingerprint: fingerprintOf(key) });
    expect(await remove('bob')).toMatchObject({ title: 'Bob', enabled: true, recipients: [publicKey('carol')] });
    expect(await remove('carol')).toMatchObject({ enabled: false, recipients: [] });
    expect((await call('state.get', {})).conversations[0]).toMatchObject({ enabled: false, recipients: [] });
    expect(notify).toHaveBeenCalledTimes(2);
  });

  it('keeps encryption on in the chat with yourself', async () => {
    const { call } = setup({ ...me, ...withKeys(SELF_CHAT_ID, true, 'bob') });
    const params = { conversationId: SELF_CHAT_ID, fingerprint: fingerprintOf('bob') };
    expect(await call('conversation.removeKey', params)).toMatchObject({ enabled: true, recipients: [] });
  });

  it('changes nothing for a key or chat that is not there', async () => {
    const { call, storage, notify } = setup(ready);
    const fingerprint = fingerprintOf('nobody');
    expect(await call('conversation.removeKey', { conversationId: CHAT, fingerprint })).toMatchObject({ enabled: true });
    expect(await call('conversation.removeKey', { conversationId: 'x', fingerprint })).toMatchObject({ enabled: false });
    expect(await call('conversation.delete', { conversationId: 'x' })).toBeNull();
    expect(storage.set).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it('never ends with encryption on and no key, whatever the order', async () => {
    const { raw, call } = setup({ ...me, ...withKeys(CHAT, false, 'bob') });
    await Promise.all([
      raw('conversation.removeKey', { conversationId: CHAT, fingerprint: fingerprintOf('bob') }),
      raw('conversation.setEnabled', { conversation: ref(), enabled: true }),
    ]);
    expect((await call('state.get', {})).conversations[0]).toMatchObject({ enabled: false, recipients: [] });
  });

  it('deletes a chat', async () => {
    const { call, notify } = setup(ready);
    expect(await call('conversation.delete', { conversationId: CHAT })).toBeNull();
    expect((await call('state.get', {})).conversations).toEqual([]);
    expect(notify).toHaveBeenCalledTimes(1);
  });
});

describe('messages', () => {
  it("encrypts for the chat's keys and the user's own, with public halves only", async () => {
    const { call, crypto } = setup({ ...me, ...withKeys(CHAT, false, 'bob', 'me') });
    const { wire } = await call('message.encrypt', { conversationId: CHAT, text: 'hi' }, 'teams');
    expect(wire).toBe(`hi|${fps('bob', 'me').join(',')}`);
    expect(crypto.encryptText).toHaveBeenCalledWith('hi', [publicKey('bob'), publicKey('me')]);
  });

  it('uses the keys as they are after a removal requested just before', async () => {
    const { call, raw } = setup(ready);
    const removal = call('conversation.removeKey', { conversationId: CHAT, fingerprint: fingerprintOf('bob') });
    expect(await raw('message.encrypt', { conversationId: CHAT, text: 'hi' })).toEqual(fail('NO_RECIPIENT'));
    await removal;
  });

  it('refuses to encrypt without an identity, a key or text', async () => {
    const params = { conversationId: CHAT, text: 'hi' };
    expect(await setup(withKeys(CHAT, true, 'bob')).raw('message.encrypt', params)).toEqual(fail('NO_IDENTITY'));
    expect(await setup(me).raw('message.encrypt', params)).toEqual(fail('NO_RECIPIENT'));
    expect(await setup(ready).raw('message.encrypt', { ...params, text: ' \n' })).toEqual(fail('EMPTY'));
  });

  it('refuses a result that does not fit in one message', async () => {
    const { raw, crypto } = setup(ready);
    crypto.encryptText.mockResolvedValueOnce('x'.repeat(MAX_WIRE_CHARS + 1));
    expect(await raw('message.encrypt', { conversationId: CHAT, text: 'hi' })).toEqual(fail('TOO_LONG'));
  });

  it('encrypts for the user alone in the chat with yourself', async () => {
    const { wire } = await setup(me).call('message.encrypt', { conversationId: SELF_CHAT_ID, text: 'note' });
    expect(wire).toBe(`note|${fingerprintOf('me')}`);
  });

  it('decrypts with the current key and with old ones', async () => {
    const { call, raw } = setup({ ...me, oldIdentities: [identity('old')] });
    for (const key of ['me', 'old']) {
      expect(await call('message.decrypt', { wire: `hi|${fingerprintOf(key)}` }, 'teams')).toEqual({ text: 'hi' });
    }
    expect(await raw('message.decrypt', { wire: `hi|${fingerprintOf('bob')}` })).toEqual(fail('NOT_FOR_ME'));
  });

  it('decrypts with old keys alone, and answers NO_IDENTITY when there is none', async () => {
    const wire = `hi|${fingerprintOf('old')}`;
    expect(await setup({ oldIdentities: [identity('old')] }).call('message.decrypt', { wire })).toEqual({ text: 'hi' });
    expect(await setup().raw('message.decrypt', { wire })).toEqual(fail('NO_IDENTITY'));
  });
});

describe('public key', () => {
  it('is shared as a K1 message and exported as PEM', async () => {
    const { call } = setup(me);
    expect(await call('publicKey.share', {}, 'teams')).toEqual({
      wire: `<@@#@!#$@|Kq7#Zx9!vR4$Tn2@|#$@!#@@>\nK1{${spkiOf('me')}}`,
    });
    expect(await call('publicKey.exportPem', {}, 'teams')).toEqual({ pem: `PUBLIC PEM ${spkiOf('me')}` });
  });

  it('is not there without an identity', async () => {
    const { raw } = setup();
    expect(await raw('publicKey.share', {})).toEqual(fail('NO_IDENTITY'));
    expect(await raw('publicKey.exportPem', {})).toEqual(fail('NO_IDENTITY'));
  });

  it('inspects keys without saving them and marks own ones, old ones too', async () => {
    const { call, raw, storage } = setup({ ...me, oldIdentities: [identity('old')] });
    expect(await call('publicKey.inspect', { text: 'me,old,bob' }, 'teams')).toEqual({
      keys: [
        { ...publicKey('me'), mine: true },
        { ...publicKey('old'), mine: true },
        { ...publicKey('bob'), mine: false },
      ],
    });
    expect(await raw('publicKey.inspect', { text: 'bad' })).toEqual(fail('BAD_PEM'));
    expect(storage.set).not.toHaveBeenCalled();
    expect((await setup().call('publicKey.inspect', { text: 'bob' })).keys[0]?.mine).toBe(false);
  });
});

describe('identity', () => {
  it('is generated, and the one before is kept for old messages', async () => {
    const { call, notify, crypto } = setup();
    const first = await call('identity.generate', { bits: 2048 });
    expect(crypto.generateKeyPair).toHaveBeenCalledWith(2048);
    expect(first).toEqual({ ...publicKey('generated-1'), createdAt: 100, origin: 'generated' });
    expect(await call('identity.listOld', {})).toEqual([]);
    const second = await call('identity.generate', { bits: 4096 });
    expect((await call('state.get', {})).identity).toEqual(second);
    expect(await call('identity.listOld', {})).toEqual([first]);
    expect(notify).toHaveBeenCalledTimes(2);
    expect(await call('message.decrypt', { wire: `hi|${first.fingerprint}` })).toEqual({ text: 'hi' });
  });

  it('is imported, with or without the public key', async () => {
    const { call, raw, crypto } = setup();
    expect(await call('identity.import', { privatePem: 'a', publicPem: ' ' })).toEqual({
      ...publicKey('a'),
      createdAt: 100,
      origin: 'imported',
    });
    expect(crypto.readKeyPair).toHaveBeenLastCalledWith('a', undefined);
    expect(await raw('identity.import', { privatePem: 'b', publicPem: 'c' })).toEqual(fail('KEY_MISMATCH'));
    expect(await raw('identity.import', { privatePem: '' })).toEqual(fail('BAD_PEM'));
    expect((await call('state.get', {})).identity?.fingerprint).toBe(fingerprintOf('a'));
  });

  it('does not change when the current one is imported again', async () => {
    const { call, storage, notify } = setup(me);
    expect(await call('identity.import', { privatePem: 'me' })).toMatchObject({ createdAt: 1, origin: 'generated' });
    expect(storage.set).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it('comes back from the old list when an old one is imported', async () => {
    const { call } = setup({ ...me, oldIdentities: [identity('older'), identity('old')] });
    await call('identity.import', { privatePem: 'old' });
    expect((await call('state.get', {})).identity?.fingerprint).toBe(fingerprintOf('old'));
    expect((await call('identity.listOld', {})).map((key) => key.fingerprint)).toEqual(fps('me', 'older'));
  });

  it('keeps every key when several are generated at the same time', async () => {
    const { call } = setup(me);
    await Promise.all([1, 2, 3].map(() => call('identity.generate', { bits: 2048 })));
    expect(await call('identity.listOld', {})).toHaveLength(3);
  });

  it('exports the private key only when there is one', async () => {
    expect(await setup(me).call('identity.exportPrivatePem', {})).toEqual({ pem: `PRIVATE PEM ${pkcs8Of('me')}` });
    expect(await setup().raw('identity.exportPrivatePem', {})).toEqual(fail('NO_IDENTITY'));
  });

  it('exports exactly the key that is named, the current one or an old one', async () => {
    const { call, raw, storage } = setup({ ...me, oldIdentities: [identity('older'), identity('old')] });
    for (const name of ['old', 'me', 'older']) {
      const answer = await call('identity.exportPrivatePem', { fingerprint: fingerprintOf(name) });
      expect(answer, name).toEqual({ pem: `PRIVATE PEM ${pkcs8Of(name)}` });
    }
    expect(await call('identity.exportPrivatePem', {})).toEqual({ pem: `PRIVATE PEM ${pkcs8Of('me')}` });
    expect(storage.set).not.toHaveBeenCalled();

    await call('identity.deleteOld', { fingerprint: fingerprintOf('old') });
    expect(await raw('identity.exportPrivatePem', { fingerprint: fingerprintOf('old') })).toEqual(fail('BAD_REQUEST'));
  });

  it('refuses the content script every private key, named or not', async () => {
    const { raw, crypto } = setup({ ...me, oldIdentities: [identity('old')] });
    for (const params of [{}, { fingerprint: fingerprintOf('me') }, { fingerprint: fingerprintOf('old') }]) {
      expect(await raw('identity.exportPrivatePem', params, 'teams')).toEqual(fail('FORBIDDEN'));
    }
    expect(crypto.privateKeyToPem).not.toHaveBeenCalled();
  });

  it('restores from backups: the old key first, the current one second, and both can be read', async () => {
    const before = setup({ ...me, oldIdentities: [identity('old')] });
    const pems = [{ fingerprint: fingerprintOf('old') }, {}].map((params) => before.call('identity.exportPrivatePem', params));
    const after = setup();
    for (const { pem } of await Promise.all(pems)) {
      const name = Buffer.from(pem.replace('PRIVATE PEM ', ''), 'base64').toString().replace(`${SECRET} `, '');
      await after.call('identity.import', { privatePem: name });
    }
    expect((await after.call('state.get', {})).identity?.fingerprint).toBe(fingerprintOf('me'));
    for (const name of ['old', 'me']) {
      expect(await after.call('message.decrypt', { wire: `hi|${fingerprintOf(name)}` })).toEqual({ text: 'hi' });
    }
  });

  it('deletes an old key, and never the current one', async () => {
    const { call, notify } = setup({ ...me, oldIdentities: [identity('old')] });
    await call('identity.deleteOld', { fingerprint: fingerprintOf('me') });
    expect(notify).not.toHaveBeenCalled();
    await call('identity.deleteOld', { fingerprint: fingerprintOf('old') });
    expect(notify).toHaveBeenCalledTimes(1);
    expect(await call('identity.listOld', {})).toEqual([]);
    expect((await call('state.get', {})).identity?.fingerprint).toBe(fingerprintOf('me'));
  });
});

describe('options.open', () => {
  it('opens the page, also for Teams, and reports a failure', async () => {
    const { call, raw, openOptions } = setup();
    expect(await call('options.open', {}, 'teams')).toBeNull();
    expect(openOptions).toHaveBeenCalledTimes(1);
    openOptions.mockRejectedValueOnce(new Error('x'));
    expect(await raw('options.open', {})).toEqual(fail('INTERNAL'));
  });
});

it('never lets the private key out, except in the private key export', async () => {
  const { raw } = setup({ ...ready, oldIdentities: [identity('old')] });
  const conversation = ref();
  const fingerprint = fingerprintOf('bob');
  const calls: Record<Exclude<RpcMethod, 'identity.exportPrivatePem'>, Record<string, unknown>> = {
    'state.get': {},
    'preferences.set': { codeBlock: false },
    'conversation.setEnabled': { conversation, enabled: true },
    'conversation.saveKeys': { conversation, text: 'bob,carol', mode: 'replace' },
    'message.encrypt': { conversationId: CHAT, text: 'hi' },
    'message.decrypt': { wire: `hi|${fingerprintOf('me')}` },
    'publicKey.share': {},
    'publicKey.inspect': { text: 'me,bob' },
    'publicKey.exportPem': {},
    'identity.generate': { bits: 2048 },
    'identity.import': { privatePem: 'new' },
    'identity.listOld': {},
    'conversation.removeKey': { conversationId: CHAT, fingerprint },
    'conversation.delete': { conversationId: CHAT },
    'identity.deleteOld': { fingerprint: fingerprintOf('old') },
    'options.open': {},
  };
  const encodedSecret = Buffer.from(SECRET).toString('base64').slice(0, 8);
  expect(pkcs8Of('me')).toContain(encodedSecret);
  for (const [method, params] of Object.entries(calls)) {
    const response = await raw(method, params);
    expect(response, method).toMatchObject({ ok: true });
    expect(JSON.stringify(response), method).not.toMatch(new RegExp(`pkcs8|${encodedSecret}`));
  }
});

it('passes on the reason of an AppError', async () => {
  const { raw, crypto } = setup(me);
  crypto.decryptWire.mockRejectedValueOnce(new AppError('CORRUPT'));
  expect(await raw('message.decrypt', { wire: 'x' })).toEqual(fail('CORRUPT'));
});
