import { describeError, type ErrorCode } from '../../shared/errors';
import { h } from '../ui/dom';
import { setAttr, setDisabled, setShown, setText } from './dom-state';

export interface SecureInputModel {
  /** The chat whose draft is shown; null shows no draft at all. */
  id: string | null;
  title: string;
  shown: boolean;
  readOnly: boolean;
  sendDisabled: boolean;
  /** Messages of this chat are still on their way, and it takes a while. */
  sending: boolean;
}

export interface SecureInput {
  readonly element: HTMLElement;
  readonly textarea: HTMLTextAreaElement;
  render(model: SecureInputModel): void;
  /** The draft of the chat on screen, as it is in the box now. */
  text(): string;
  /** Adds text below what is already written for the chat, unless it is there already. */
  addToDraft(id: string, text: string): void;
  clearDraft(id: string): void;
  /** Puts text that was not sent back above what has been written since. */
  putBack(id: string, text: string): void;
  setError(id: string, code: ErrorCode | null): void;
  /** The user changed the text. */
  edited(): void;
}

const HELP = 'Enter để gửi, Shift+Enter để xuống dòng';
const SENDING = 'Đang gửi… Đừng đóng trang này.';

/** The encrypted input. Drafts live in this closure only: never in storage, never in the page. */
export function createSecureInput(onSend: (event: Event) => void): SecureInput {
  const drafts = new Map<string, string>();
  const errors = new Map<string, ErrorCode>();
  let shownId: string | null = null;

  const textarea = h('textarea', {
    ref: 'secure-input',
    attrs: {
      rows: 1,
      autocomplete: 'off',
      // Chrome's enhanced spell check and Edge's writing help send what is typed to a server.
      spellcheck: 'false',
      writingsuggestions: 'false',
      'aria-describedby': 'tce-help tce-secure-error',
    },
  });
  const send = h('button', {
    ref: 'secure-send',
    class: 'primary',
    type: 'button',
    text: 'Gửi',
    attrs: { 'aria-label': 'Gửi tin mã hoá' },
    on: { click: onSend },
  });
  const error = h('p', {
    ref: 'secure-error',
    class: 'error',
    attrs: { id: 'tce-secure-error', role: 'alert', 'aria-live': 'assertive' },
  });
  const help = h('p', { class: 'help', text: HELP, attrs: { id: 'tce-help', 'aria-live': 'polite' } });
  const element = h('div', { class: 'secure' }, h('div', { class: 'secure-row' }, textarea, send), help, error);
  element.hidden = true;

  /** field-sizing in the stylesheet does this from Chrome 123 on. */
  function grow(): void {
    if (globalThis.CSS?.supports?.('field-sizing', 'content')) return;
    textarea.style.height = 'auto';
    // 4px: the border, which scrollHeight leaves out. The stylesheet sets the upper limit.
    if (textarea.scrollHeight > 0) textarea.style.height = `${textarea.scrollHeight + 4}px`;
  }

  function setValue(value: string): void {
    textarea.value = value;
    grow();
  }

  function keepDraft(): void {
    if (shownId === null) return;
    if (textarea.value) drafts.set(shownId, textarea.value);
    else drafts.delete(shownId);
  }

  function renderError(): void {
    const code = shownId === null ? undefined : errors.get(shownId);
    setText(error, code ? describeError(code) : '');
    setAttr(textarea, 'aria-invalid', code ? 'true' : null);
  }

  return {
    element,
    textarea,
    render({ id, title, shown, readOnly, sendDisabled, sending }) {
      if (id !== shownId) {
        keepDraft();
        shownId = id;
        setValue(id === null ? '' : (drafts.get(id) ?? ''));
      }
      const label = id === null ? 'Đang chuyển cuộc chat…' : `Nhắn tin mã hoá cho ${title}…`;
      setAttr(textarea, 'placeholder', label);
      setAttr(textarea, 'aria-label', label);
      if (textarea.readOnly !== readOnly) textarea.readOnly = readOnly;
      setDisabled(send, sendDisabled);
      setText(help, sending ? SENDING : HELP);
      renderError();
      const appears = shown && element.hidden;
      setShown(element, shown);
      // The text has no height to measure while the element is hidden.
      if (appears) grow();
    },
    text: () => (shownId === null ? '' : textarea.value),
    addToDraft(id, text) {
      if (id === shownId) keepDraft();
      const draft = drafts.get(id) ?? '';
      if (draft === text || draft.endsWith(`\n${text}`)) return;
      const next = draft ? `${draft}\n${text}` : text;
      drafts.set(id, next);
      if (id === shownId) setValue(next);
    },
    clearDraft(id) {
      drafts.delete(id);
      if (id === shownId) setValue('');
    },
    putBack(id, text) {
      if (id === shownId) keepDraft();
      const draft = drafts.get(id);
      const next = draft ? `${text}\n${draft}` : text;
      drafts.set(id, next);
      if (id !== shownId) return;
      const { selectionStart, selectionEnd } = textarea;
      const added = next.length - (draft?.length ?? 0);
      setValue(next);
      // The user may be typing in the middle of the text.
      if (draft) textarea.setSelectionRange(selectionStart + added, selectionEnd + added);
    },
    setError(id, code) {
      if (code) errors.set(id, code);
      else errors.delete(id);
      renderError();
    },
    edited() {
      // While there is text the error stays: a send can fail while the user is typing the next message.
      if (shownId !== null && !textarea.value) errors.delete(shownId);
      renderError();
      grow();
    },
  };
}
