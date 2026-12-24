import { errorCodeOf, type ErrorCode } from '../shared/errors';
import { DEFAULT_PREFERENCES, type ConversationSettings, type IdentityInfo, type Preferences } from '../shared/types';
import type { Backend, SettingsView } from './contracts';
import { titleId } from './teams/title-id';

export interface SettingsViewOptions {
  /** Called once when loading fails for good, and not again until a load has succeeded in between. */
  onError?: (code: ErrorCode) => void;
  /** Pause between two attempts. */
  wait?: (ms: number) => Promise<void>;
}

/** Pauses after the first and the second failed attempt; the third one is the last. */
const RETRY_PAUSES = [200, 800] as const;

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Starts loading right away. refresh() never rejects. */
export function createSettingsView(backend: Backend, options: SettingsViewOptions = {}): SettingsView {
  const wait = options.wait ?? pause;
  const listeners = new Set<{ call: () => void }>();
  let loaded = false;
  let identity: IdentityInfo | null = null;
  let preferences: Preferences = DEFAULT_PREFERENCES;
  // A Map, because ids come from the page and "__proto__" would find something in an object.
  let conversations: ReadonlyMap<string, ConversationSettings> = new Map();
  let running: Promise<void> | null = null;
  let changedMeanwhile = false;
  let errorReported = false;

  async function load(): Promise<void> {
    const state = await backend.call('state.get', {});
    // Read everything before storing anything: a bad answer must not leave half of a new state.
    const next = new Map(state.conversations.map((item) => [item.id, item]));
    identity = state.identity;
    preferences = state.preferences;
    conversations = next;
    loaded = true;
    errorReported = false;
    for (const listener of [...listeners]) {
      try {
        listener.call();
      } catch {
        // One broken listener must not keep the others from hearing about the change.
      }
    }
  }

  async function loadWithRetries(): Promise<void> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await load();
      } catch (error) {
        const ms = RETRY_PAUSES[attempt];
        if (ms === undefined) return report(errorCodeOf(error));
        await wait(ms);
      }
    }
  }

  function report(code: ErrorCode): void {
    if (errorReported) return;
    errorReported = true;
    try {
      options.onError?.(code);
    } catch {
      // Showing the error failed; the state is still the last known one.
    }
  }

  async function run(): Promise<void> {
    do {
      changedMeanwhile = false;
      await loadWithRetries();
    } while (changedMeanwhile);
    running = null;
  }

  function refresh(): Promise<void> {
    // The answer on its way may be older than the change this call is about.
    if (running) changedMeanwhile = true;
    else running = run();
    return running;
  }

  void refresh();

  return {
    get loaded() {
      return loaded;
    },
    get identity() {
      return identity;
    },
    get preferences() {
      return preferences;
    },
    conversation: (id) => conversations.get(id) ?? null,
    titled(title) {
      const id = titleId(title);
      return [...conversations.values()].filter((chat) => titleId(chat.title) === id);
    },
    subscribe(listener) {
      const entry = { call: listener };
      listeners.add(entry);
      return () => {
        listeners.delete(entry);
      };
    },
    refresh,
  };
}
