/**
 * Entry point of the service worker. Chrome stops and restarts the worker at will, so listeners are
 * registered synchronously here and nothing is kept in memory between calls.
 */
import { cryptoApi } from '../crypto/index';
import { TEAMS_ORIGINS } from '../shared/constants';
import { STATE_CHANGED, type RpcResponse } from '../shared/rpc';
import { resolveCaller } from './access';
import { createHandlers, isRpcRequest } from './handlers';
import { createStore } from './store';

/** For calls whose failure is normal: no page is open, or a tab has no content script. */
async function attempt(action: () => unknown): Promise<void> {
  try {
    await action();
  } catch {
    // Nothing to do.
  }
}

function notify(): void {
  const message = { type: STATE_CHANGED };
  void attempt(() => chrome.runtime.sendMessage(message));
  void attempt(async () => {
    const tabs = await chrome.tabs.query({ url: TEAMS_ORIGINS.map((origin) => `${origin}/*`) });
    for (const { id } of tabs) {
      if (id !== undefined) void attempt(() => chrome.tabs.sendMessage(id, message));
    }
  });
}

const handle = createHandlers({
  store: createStore({
    get: (keys) => chrome.storage.local.get(keys),
    set: (items) => chrome.storage.local.set(items),
  }),
  crypto: cryptoApi,
  now: () => Date.now(),
  notify,
  openOptions: () => chrome.runtime.openOptionsPage(),
});

chrome.runtime.onMessage.addListener((message: unknown, sender, sendResponse: (response: RpcResponse) => void) => {
  if (!isRpcRequest(message)) return false;
  const caller = resolveCaller(sender, chrome.runtime.id);
  if (!caller) {
    sendResponse({ ok: false, code: 'FORBIDDEN' });
    return false;
  }
  void attempt(async () => sendResponse(await handle(message, caller)));
  // Keeps the channel open for the answer.
  return true;
});

chrome.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === 'install') void attempt(() => chrome.runtime.openOptionsPage());
});

// The private key is in this storage; content scripts must not be able to read it.
void attempt(() => chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' }));
