/** A stand-in for Teams web with the markup of docs/teams-dom.md. */
import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { loadState } from './api';
import { Composer, type EditorOptions } from './composer';
import { MessagePane } from './messages';
import type { MockHooks, MockState } from './protocol';

const params = new URLSearchParams(location.search);
const SWITCH_DELAY = Number(params.get('switch') ?? 0);
const IGNORE_CLICKS = Number(params.get('ignoreClicks') ?? 0);
const EDITOR_OPTIONS: EditorOptions = {
  codeBlocks: params.get('codeBlocks') !== 'none',
  paste: { delay: Number(params.get('pasteDelay') ?? 0), twice: params.get('paste') === 'twice' },
};
const POLL_MS = 100;
document.documentElement.dataset.theme = params.get('theme') === 'dark' ? 'dark' : 'light';

let setMounted: (mounted: boolean) => void = () => undefined;
const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

const hooks: MockHooks = {
  seen: [],
  ignoredClicks: 0,
  async remount() {
    flushSync(() => setMounted(false));
    await nextFrame();
    flushSync(() => setMounted(true));
  },
};
(window as unknown as { __mockTeams: MockHooks }).__mockTeams = hooks;

// Plays a script of Teams that watches everything typed anywhere on the page.
for (const type of ['keydown', 'keypress', 'keyup', 'beforeinput', 'textInput', 'input', 'paste', 'compositionupdate']) {
  window.addEventListener(
    type,
    (event) => {
      const text =
        event instanceof KeyboardEvent
          ? event.key
          : event instanceof ClipboardEvent
            ? (event.clipboardData?.getData('text/plain') ?? '')
            : ((event as InputEvent).data ?? '');
      hooks.seen.push({ type, target: event.target instanceof Element ? event.target.tagName : '', text });
    },
    true,
  );
}

function useServerState(): [MockState | null, () => void] {
  const [state, setState] = useState<MockState | null>(null);
  const poll = useRef<() => void>(() => undefined);
  useEffect(() => {
    let version = 0;
    let stopped = false;
    const load = async () => {
      const next = await loadState(version).catch(() => null);
      if (stopped || !next || next.version <= version) return;
      version = next.version;
      setState(next);
    };
    poll.current = () => void load();
    const timer = setInterval(poll.current, POLL_MS);
    poll.current();
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, []);
  return [state, () => poll.current()];
}

function Teams({ state, reload }: { state: MockState; reload: () => void }) {
  const [selected, setSelected] = useState(() => state.chats[0]?.id ?? '');
  const [composerChat, setComposerChat] = useState(selected);
  const [mounted, setMountedState] = useState(true);
  const [drafts] = useState(() => new Map(Object.entries(state.drafts)));
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  setMounted = setMountedState;

  const real = (id: string) => state.aliases[id] ?? id;
  const chat = state.chats.find((entry) => entry.id === real(selected));
  const title = chat?.title ?? '';
  useEffect(() => {
    document.title = `Chat | ${title} | Microsoft Teams`;
  }, [title]);

  const open = (id: string) => {
    clearTimeout(timer.current);
    setSelected(id);
    if (SWITCH_DELAY > 0) timer.current = setTimeout(() => setComposerChat(id), SWITCH_DELAY);
    else setComposerChat(id);
  };

  return (
    <div className="app">
      <nav aria-label="Chat list">
        <strong>{state.me}</strong>
        {state.chats.map((entry) => (
          <button
            key={entry.id}
            type="button"
            data-tid="chat-list-item"
            data-mock-chat={entry.id}
            aria-current={entry.id === chat?.id}
            onClick={() => open(entry.id)}
          >
            {entry.title}
          </button>
        ))}
      </nav>
      {chat && (
        <main>
          <div id={`chat-header-${chat.id}`} className="header">
            <h2 data-tid="chat-title">{title}</h2>
            <button type="button" role="tab" data-tid="tab-item-com.microsoft.chattabs.chat" value={chat.id}>
              Chat
            </button>
          </div>
          <MessagePane key={chat.id} messages={state.messages[chat.id] ?? []} mounted={mounted} />
          <div data-tid="message-pane-footer">
            <Composer
              chatId={real(composerChat)}
              drafts={drafts}
              ignoreClicks={IGNORE_CLICKS}
              editorOptions={EDITOR_OPTIONS}
              hooks={hooks}
              onSent={reload}
            />
          </div>
        </main>
      )}
    </div>
  );
}

function App() {
  const [state, reload] = useServerState();
  return state && <Teams state={state} reload={reload} />;
}

const container = document.getElementById('app');
if (container) createRoot(container).render(<App />);
