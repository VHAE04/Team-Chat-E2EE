import type { ShowToast, ToastKind } from '../contracts';
import { createHost, h } from '../ui/dom';
import { BASE_CSS, syncTheme } from '../ui/theme';

const VISIBLE_MS: Record<ToastKind, number> = { info: 4_000, error: 8_000 };

const CSS = `${BASE_CSS}
:host {
  position: fixed;
  left: 0;
  right: 0;
  top: 56px;
  z-index: 2147483647;
  padding: 0 16px;
  pointer-events: none;
}
.toast {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  width: fit-content;
  max-width: 480px;
  margin: 0 auto;
  padding: 10px 8px 10px 14px;
  border: 1px solid var(--tce-key);
  border-radius: 6px;
  background: var(--tce-key-bg);
  color: var(--tce-key);
  box-shadow: 0 4px 16px rgb(0 0 0 / 0.28);
}
.toast[data-kind="error"] { border-color: var(--tce-error); background: var(--tce-error-bg); color: var(--tce-error); }
.text { min-width: 0; overflow-wrap: anywhere; white-space: pre-line; }
.close { flex: none; pointer-events: auto; min-height: 20px; padding: 0 6px; border: 0; background: none; line-height: 20px; }
`;

/** One message at a time, at the top: at the bottom it would lie over the message box. */
export function createToast(doc: Document): ShowToast {
  let view: { host: HTMLElement; box: HTMLElement; text: HTMLElement } | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** The message to show once the page has a body. */
  let pending: { message: string; kind: ToastKind } | null = null;

  function hide(): void {
    clearTimeout(timer);
    view?.host.remove();
  }

  function build(): NonNullable<typeof view> {
    const { host, root } = createHost('tce-toast', CSS);
    const text = h('div', { class: 'text', ref: 'toast-text' });
    const close = h('button', {
      ref: 'toast-close',
      class: 'close',
      type: 'button',
      text: '✕',
      title: 'Đóng',
      attrs: { 'aria-label': 'Đóng' },
      on: { click: hide },
    });
    // The close button stays outside the live region, or it would be read out with every message.
    const box = h('div', { class: 'toast' }, text, close);
    root.appendChild(box);
    return { host, box, text };
  }

  function show(body: HTMLElement, message: string, kind: ToastKind): void {
    view ??= build();
    const { host, box, text } = view;
    box.setAttribute('data-kind', kind);
    text.setAttribute('role', kind === 'error' ? 'alert' : 'status');
    if (host.parentNode !== body) body.appendChild(host);
    syncTheme(host, body);
    // Last, because screen readers announce changes of a live region that is already in the page.
    text.textContent = message;
    clearTimeout(timer);
    timer = setTimeout(hide, VISIBLE_MS[kind]);
  }

  function waitForBody(): void {
    const observer = new MutationObserver(() => {
      if (!doc.body || !pending) return;
      observer.disconnect();
      const { message, kind } = pending;
      pending = null;
      show(doc.body, message, kind);
    });
    observer.observe(doc, { childList: true, subtree: true });
  }

  return (message, kind = 'info') => {
    // The type says there is always a body; at document_start there is none.
    const body = doc.body as HTMLElement | null;
    if (body && !pending) return show(body, message, kind);
    const waiting = pending !== null;
    pending = { message, kind };
    if (!waiting) waitForBody();
  };
}
