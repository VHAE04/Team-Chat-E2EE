import type { InputShield, ShieldHandlers } from '../contracts';

const PLAIN_EVENTS = [
  'keypress',
  'keyup',
  'beforeinput',
  // Old, but Chrome still fires it with the typed text in it, and React listens for it.
  'textInput',
  'copy',
  'cut',
  'compositionstart',
  'compositionupdate',
  'compositionend',
  'dragstart',
] as const;

/**
 * Hides everything typed or pasted in our own elements from the page. It has to be created at
 * document_start: among capture listeners on window, the one added first runs first.
 */
export function createInputShield(win: Window): InputShield {
  /** One host may be protected more than once; it stays protected until every protection has ended. */
  const hosts = new Map<EventTarget, Set<ShieldHandlers>>();
  const listeners = new AbortController();

  function listen<E extends Event>(type: string, react?: (event: E, handlers: ShieldHandlers) => void): void {
    win.addEventListener(
      type,
      (event) => {
        // An event from inside a closed shadow root has the host as its target out here.
        const protections = event.target && hosts.get(event.target);
        if (!protections) return;
        event.stopImmediatePropagation();
        if (!react) return;
        for (const handlers of [...protections]) {
          try {
            react(event as E, handlers);
          } catch {
            // Reported errors reach the page's own error handlers.
          }
        }
      },
      { capture: true, signal: listeners.signal },
    );
  }

  // Without this the browser would leave Teams and open a dropped file.
  const refuseDrop = (event: Event): void => event.preventDefault();

  listen<KeyboardEvent>('keydown', (event, handlers) => handlers.keydown?.(event));
  listen<Event>('input', (event, handlers) => handlers.input?.(event));
  listen<ClipboardEvent>('paste', (event, handlers) => handlers.paste?.(event));
  listen('dragover', refuseDrop);
  listen('drop', refuseDrop);
  for (const type of PLAIN_EVENTS) listen(type);

  return {
    protect(host, handlers = {}) {
      const own = { ...handlers };
      const protections = hosts.get(host) ?? new Set<ShieldHandlers>();
      protections.add(own);
      hosts.set(host, protections);
      return () => {
        protections.delete(own);
        if (protections.size === 0 && hosts.get(host) === protections) hosts.delete(host);
      };
    },
    destroy() {
      listeners.abort();
      hosts.clear();
    },
  };
}
