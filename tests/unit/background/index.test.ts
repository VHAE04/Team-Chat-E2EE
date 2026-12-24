import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TEAMS_ORIGINS } from '../../../src/shared/constants';
import { RPC_CHANNEL, STATE_CHANGED } from '../../../src/shared/rpc';
import { fail, fakeCrypto, fakeStorage, identity } from './support';

vi.mock('../../../src/crypto/index', () => ({ cryptoApi: fakeCrypto() }));

const ID = 'abcdefghijklmnopabcdefghijklmnop';
const page = { id: ID, url: `chrome-extension://${ID}/options.html`, origin: `chrome-extension://${ID}` };
const onTeams = (origin: string) => ({ id: ID, url: `${origin}/v2/`, origin, frameId: 0, tab: { id: 1 } });
const teams = onTeams('https://teams.cloud.microsoft');

type OnMessage = (message: unknown, sender: unknown, sendResponse: (response: unknown) => void) => boolean;
type OnInstalled = (details: { reason: string }) => void;

function fakeChrome() {
  const storage = fakeStorage({ identity: identity('me') });
  return {
    runtime: {
      id: ID,
      onMessage: { addListener: vi.fn<(listener: OnMessage) => void>() },
      onInstalled: { addListener: vi.fn<(listener: OnInstalled) => void>() },
      openOptionsPage: vi.fn(async () => undefined),
      sendMessage: vi.fn(async (_message: unknown) => undefined),
    },
    storage: {
      local: { get: storage.get, set: storage.set, setAccessLevel: vi.fn(async (_options: unknown) => undefined) },
    },
    tabs: {
      query: vi.fn(async (_query: unknown): Promise<{ id?: number }[]> => [{ id: 1 }, {}, { id: 2 }]),
      sendMessage: vi.fn(async (_id: number, _message: unknown) => undefined),
    },
  };
}

let chromeApi: ReturnType<typeof fakeChrome>;
const start = () => import('../../../src/background/index');
const request = (method: string, params: unknown = {}) => ({ channel: RPC_CHANNEL, method, params });

function send(message: unknown, sender: unknown) {
  const listener = chromeApi.runtime.onMessage.addListener.mock.calls[0]![0];
  const sendResponse = vi.fn<(response: unknown) => void>();
  return { kept: listener(message, sender, sendResponse), sendResponse };
}

async function ask(message: unknown, sender: unknown): Promise<unknown> {
  const { sendResponse } = send(message, sender);
  await vi.waitFor(() => expect(sendResponse).toHaveBeenCalledTimes(1));
  return sendResponse.mock.calls[0]![0];
}

beforeEach(() => {
  vi.resetModules();
  chromeApi = fakeChrome();
  vi.stubGlobal('chrome', chromeApi);
});
afterEach(() => void vi.unstubAllGlobals());

describe('start', () => {
  it('registers its listeners and closes storage to content scripts', async () => {
    await start();
    expect(chromeApi.runtime.onMessage.addListener).toHaveBeenCalledTimes(1);
    expect(chromeApi.runtime.onInstalled.addListener).toHaveBeenCalledTimes(1);
    expect(chromeApi.storage.local.setAccessLevel).toHaveBeenCalledWith({ accessLevel: 'TRUSTED_CONTEXTS' });
  });

  it('works when the access level cannot be set', async () => {
    chromeApi.storage.local.setAccessLevel.mockRejectedValue(new Error('no'));
    await start();
    expect(await ask(request('state.get'), page)).toMatchObject({ ok: true });
  });

  it('opens the options page on the first install only', async () => {
    await start();
    const listener = chromeApi.runtime.onInstalled.addListener.mock.calls[0]![0];
    listener({ reason: 'update' });
    listener({ reason: 'chrome_update' });
    expect(chromeApi.runtime.openOptionsPage).not.toHaveBeenCalled();
    listener({ reason: 'install' });
    expect(chromeApi.runtime.openOptionsPage).toHaveBeenCalledTimes(1);
  });
});

describe('messages', () => {
  beforeEach(start);

  it.each([{ type: STATE_CHANGED }, null, 'x', { channel: 'other' }])('leaves %j to other listeners', (message) => {
    const { kept, sendResponse } = send(message, page);
    expect(kept).toBe(false);
    expect(sendResponse).not.toHaveBeenCalled();
  });

  it('keeps the channel open while it works', async () => {
    const { kept, sendResponse } = send(request('state.get'), teams);
    expect(kept).toBe(true);
    await vi.waitFor(() => expect(sendResponse).toHaveBeenCalledWith(expect.objectContaining({ ok: true })));
  });

  it.each([
    { ...teams, frameId: 2 },
    onTeams('https://teams.cloud.microsoft.evil.com'),
    onTeams('https://teams.live.com.evil.com'),
    onTeams('http://teams.live.com'),
    { ...page, id: 'other' },
  ])('refuses an unknown sender (%#)', async (sender) => {
    expect(await ask(request('state.get'), sender)).toEqual(fail('FORBIDDEN'));
    expect(chromeApi.storage.local.get).not.toHaveBeenCalled();
  });

  it.each(TEAMS_ORIGINS)('answers the content script on %s', async (origin) => {
    expect(await ask(request('state.get'), onTeams(origin))).toMatchObject({ ok: true });
    expect(await ask(request('preferences.set', { codeBlock: false }), onTeams(origin))).toEqual(fail('FORBIDDEN'));
  });

  it('gives the private key to its own page and not to Teams', async () => {
    expect(await ask(request('identity.exportPrivatePem'), teams)).toEqual(fail('FORBIDDEN'));
    expect(await ask(request('identity.exportPrivatePem'), page)).toMatchObject({ ok: true });
  });

  it('opens the options page for Teams', async () => {
    expect(await ask(request('options.open'), teams)).toEqual({ ok: true, value: null });
    expect(chromeApi.runtime.openOptionsPage).toHaveBeenCalledTimes(1);
  });
});

describe('notification of a change', () => {
  beforeEach(start);
  const message = { type: STATE_CHANGED };

  it('reaches extension pages and every Teams tab, also when some do not listen', async () => {
    chromeApi.runtime.sendMessage.mockRejectedValue(new Error('Receiving end does not exist'));
    chromeApi.tabs.sendMessage.mockRejectedValue(new Error('Receiving end does not exist'));
    expect(await ask(request('identity.generate', { bits: 2048 }), page)).toMatchObject({ ok: true });
    await vi.waitFor(() => expect(chromeApi.tabs.sendMessage).toHaveBeenCalledTimes(2));
    expect(chromeApi.tabs.query).toHaveBeenCalledWith({
      url: ['https://teams.cloud.microsoft/*', 'https://teams.live.com/*'],
    });
    expect(chromeApi.tabs.sendMessage.mock.calls).toEqual([
      [1, message],
      [2, message],
    ]);
    expect(chromeApi.runtime.sendMessage).toHaveBeenCalledWith(message);
  });

  it('is sent after a change of the preferences', async () => {
    expect(await ask(request('preferences.set', { codeBlock: false }), page)).toEqual({
      ok: true,
      value: { codeBlock: false },
    });
    await vi.waitFor(() => expect(chromeApi.tabs.sendMessage).toHaveBeenCalledTimes(2));
    expect(chromeApi.runtime.sendMessage).toHaveBeenCalledWith(message);
  });

  it('is not sent after a read', async () => {
    await ask(request('state.get'), teams);
    expect(chromeApi.runtime.sendMessage).not.toHaveBeenCalled();
    expect(chromeApi.tabs.query).not.toHaveBeenCalled();
  });
});
