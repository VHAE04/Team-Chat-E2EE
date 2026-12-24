import type { BlockedAction, SendGuard } from '../contracts';
import { SEL } from '../teams/selectors';

export interface SendGuardDeps {
  win: Window;
  /**
   * Must plain text be kept from leaving through this box? `footer` is null for an editor or a
   * button outside the chat's own box, such as the editor of a message being changed.
   */
  isProtected: (footer: Element | null) => boolean;
  onBlocked: (action: BlockedAction) => void;
}

/** So many refusals of focus in so many ms mean that the page insists on it. */
const MAX_REFUSALS = 5;
const REFUSAL_SPAN_MS = 2_000;

const EDITING_EVENTS = ['focusin', 'compositionstart', 'beforeinput', 'cut', 'paste', 'drop'] as const;

const MESSAGE = `${SEL.messageBubble}, [data-tid="chat-pane-item"]`;

/**
 * Last line of defence for the moments when Teams' box is usable although encryption is on. It has
 * to be created at document_start, so that its listeners run before the page's.
 */
export function createSendGuard({ win, isProtected, onBlocked }: SendGuardDeps): SendGuard {
  let allowing = false;
  let refusals: number[] = [];
  const listeners = new AbortController();

  function guard(event: Event, footer: Element | null, action: BlockedAction): void {
    if (!mustProtect(footer)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    try {
      onBlocked(action);
    } catch {
      // The event is already stopped, which is what counts.
    }
  }

  function mustProtect(footer: Element | null): boolean {
    try {
      return isProtected(footer);
    } catch {
      return true;
    }
  }

  function onKeydown(event: KeyboardEvent): void {
    if (!isEnter(event) || event.shiftKey || event.isComposing || event.keyCode === 229) return;
    const editor = elementOf(event.target)?.closest(SEL.editor);
    if (!editor) return;
    const footer = editor.closest(SEL.footer);
    if (!footer && !editor.closest(MESSAGE)) return;
    if (mentionListOpen(win)) return;
    guard(event, footer, footer ? 'enter' : 'edit');
  }

  function onSendButton(event: Event, action: BlockedAction): void {
    const button = elementOf(event.target)?.closest(SEL.sendButton);
    if (button) guard(event, button.closest(SEL.footer), action);
  }

  /**
   * An editor inside a message is also saved with a button, whose name is not known. So its text is
   * kept from changing at all. Focus has to be refused too: what an input method writes, as in
   * Vietnamese typing, cannot be cancelled. If the box had the focus before encryption was turned
   * on, taking it away at "compositionstart" ends the input method before it has written anything.
   */
  function onEdit(event: Event): void {
    const editor = elementOf(event.target)?.closest<HTMLElement>(SEL.editor);
    if (!editor || editor.closest(SEL.footer) || !editor.closest(MESSAGE) || !mustProtect(null)) return;
    if (event.type === 'focusin' && insistsOnFocus()) return;
    guard(event, null, 'edit');
    editor.blur();
  }

  /**
   * A page that gives the box its focus back each time would end in an endless contest. It may have
   * the focus then: the events that change the text are still stopped.
   */
  function insistsOnFocus(): boolean {
    const now = Date.now();
    refusals = refusals.filter((time) => now - time < REFUSAL_SPAN_MS);
    if (refusals.length >= MAX_REFUSALS) return true;
    refusals.push(now);
    return false;
  }

  const options = { capture: true, signal: listeners.signal };
  win.addEventListener('keydown', onKeydown, options);
  for (const type of EDITING_EVENTS) win.addEventListener(type, onEdit, options);
  // Pressing Enter or Space on the button arrives here too, as a click.
  win.addEventListener('click', (event) => { if (!allowing) onSendButton(event, 'click'); }, options);
  win.addEventListener('contextmenu', (event) => onSendButton(event, 'schedule'), options);

  return {
    allow(action) {
      const before = allowing;
      allowing = true;
      try {
        action();
      } finally {
        allowing = before;
      }
    },
    destroy() {
      listeners.abort();
    },
  };
}

function isEnter(event: KeyboardEvent): boolean {
  // keyCode as well: it is what CKEditor looks at.
  return event.key === 'Enter' || event.code === 'Enter' || event.code === 'NumpadEnter' || event.keyCode === 13;
}

function elementOf(target: EventTarget | null): Element | null {
  const node = target as Node | null;
  if (node?.nodeType === 1) return node as Element;
  return node?.nodeType === 3 ? node.parentElement : null;
}

/** A list that is in the page but hidden or empty does not take the Enter key, so it must not count. */
function mentionListOpen(win: Window): boolean {
  return [...win.document.querySelectorAll(SEL.mentionPopup)].some(
    (popup) =>
      isOnScreen(popup, win) &&
      [...popup.querySelectorAll('[role="option"]')].some((option) => isOnScreen(option, win)),
  );
}

function isOnScreen(element: Element, win: Window): boolean {
  const box = element.getBoundingClientRect();
  if (box.width <= 0 || box.height <= 0) return false;
  if (box.bottom <= 0 || box.right <= 0 || box.top >= win.innerHeight || box.left >= win.innerWidth) return false;
  // jsdom, used by the unit tests, may not have checkVisibility.
  if (typeof element.checkVisibility !== 'function') return true;
  return element.checkVisibility({ visibilityProperty: true, opacityProperty: true });
}
