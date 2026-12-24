/** Edits Teams' box with the events a user would cause, for when its editor API cannot be reached. */
import { shadowRootOf } from '../ui/dom';

/** What a paste offers; an editor takes the HTML when it can. */
export interface Clip {
  text: string;
  html?: string;
}

/** Replaces the whole content by pasting. The caller must check what the box holds afterwards. */
export function pasteOver(editor: HTMLElement, clip: Clip): void {
  withSelectedContent(editor, (win) => paste(win, editor, clip));
}

/**
 * Pastes where the editor has its own caret, for an editor that is empty. It leaves the focus where
 * it is, so the user can go on writing meanwhile, also in the middle of a Vietnamese syllable.
 */
export function pasteAtCaret(editor: HTMLElement, clip: Clip): void {
  const win = editor.ownerDocument.defaultView;
  if (win) paste(win, editor, clip);
}

function paste(win: Window & typeof globalThis, editor: HTMLElement, { text, html }: Clip): void {
  if (typeof win.DataTransfer !== 'function' || typeof win.ClipboardEvent !== 'function') return;
  const clipboardData = new win.DataTransfer();
  clipboardData.setData('text/plain', text);
  if (html !== undefined) clipboardData.setData('text/html', html);
  editor.dispatchEvent(
    new win.ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true, composed: true }),
  );
}

/** A paragraph with the marker and a code block, in the form that Teams turns into its own code block. */
export function codeBlockHtml({ marker, code }: { marker: string; code: string }): string {
  return `<p>${escapeHtml(marker)}</p><pre><code class="language-plaintext">${escapeHtml(code)}</code></pre>`;
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Empties the box the way the Backspace key does. */
export function deleteContent(editor: HTMLElement): void {
  withSelectedContent(editor, (win) => {
    // Not execCommand: it edits the DOM behind the editor's back, and the editor then undoes it.
    editor.dispatchEvent(
      new win.InputEvent('beforeinput', { inputType: 'deleteContentBackward', bubbles: true, cancelable: true, composed: true }),
    );
  });
}

/** Focuses the editor and selects all of it for the length of `action`, also when it is inert. */
function withSelectedContent(editor: HTMLElement, action: (win: Window & typeof globalThis) => void): void {
  const doc = editor.ownerDocument;
  const win = doc.defaultView;
  const selection = win?.getSelection();
  if (!win || !selection) return;

  const focused = focusedElement(doc);
  const inert: [Element, string][] = [];
  for (let element: Element | null = editor; element; element = element.parentElement) {
    const value = element.getAttribute('inert');
    if (value !== null) inert.push([element, value]);
  }
  try {
    for (const [element] of inert) element.removeAttribute('inert');
    editor.focus({ preventScroll: true });
    selection.selectAllChildren(editor);
    // The browser announces a new selection later, but the editor has to know it before `action`.
    doc.dispatchEvent(new win.Event('selectionchange'));
    action(win);
  } finally {
    for (const [element, value] of inert) element.setAttribute('inert', value);
    if (focused && focused !== editor) focused.focus({ preventScroll: true });
  }
}

/** The focused element, also when it is inside one of our own closed shadow roots. */
function focusedElement(doc: Document): HTMLElement | null {
  const active = doc.activeElement;
  if (!active || active === doc.body) return null;
  return (shadowRootOf(active)?.activeElement ?? active) as HTMLElement;
}
