import { describe, expect, it } from 'vitest';
import { CHAT, fail, setup } from './support';

const chat = { id: CHAT, title: 'Bob', enabled: true, recipients: [], updatedAt: 1 };

describe('preferences', () => {
  it('start with the code block on, for Teams as well', async () => {
    for (const caller of ['extension', 'teams'] as const) {
      expect((await setup().call('state.get', {}, caller)).preferences).toEqual({ codeBlock: true });
    }
  });

  it('are stored, and announced to the open pages', async () => {
    const { call, storage, notify } = setup({ conversations: { [CHAT]: chat } });
    expect(await call('preferences.set', { codeBlock: false })).toEqual({ codeBlock: false });
    expect(storage.set.mock.calls).toEqual([[{ preferences: { codeBlock: false } }]]);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(await call('state.get', {}, 'teams')).toMatchObject({
      preferences: { codeBlock: false },
      conversations: [{ id: CHAT, enabled: true }],
    });
    expect(await call('preferences.set', { codeBlock: true })).toEqual({ codeBlock: true });
    expect((await call('state.get', {})).preferences).toEqual({ codeBlock: true });
    expect(notify).toHaveBeenCalledTimes(2);
  });

  it('are neither written nor announced when they stay the same', async () => {
    const { call, storage, notify } = setup();
    expect(await call('preferences.set', { codeBlock: true })).toEqual({ codeBlock: true });
    expect(storage.set).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it('keep no field that is not known', async () => {
    const { raw, storage } = setup();
    expect(await raw('preferences.set', { codeBlock: false, more: 'x' })).toEqual({ ok: true, value: { codeBlock: false } });
    expect(storage.data.get('preferences')).toEqual({ codeBlock: false });
  });

  it('cannot be changed by a content script', async () => {
    const { raw, storage, notify } = setup();
    expect(await raw('preferences.set', { codeBlock: false }, 'teams')).toEqual(fail('FORBIDDEN'));
    expect(storage.set).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it('stay as they are when the write fails', async () => {
    const { raw, call, storage, notify } = setup();
    storage.set.mockRejectedValueOnce(new Error('quota'));
    expect(await raw('preferences.set', { codeBlock: false })).toEqual(fail('INTERNAL'));
    expect((await call('state.get', {})).preferences).toEqual({ codeBlock: true });
    expect(notify).not.toHaveBeenCalled();
  });
});
