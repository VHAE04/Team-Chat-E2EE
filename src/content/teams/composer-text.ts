/**
 * Reads the visible text of a CKEditor 5 editable from its DOM. innerText is no option: it returns
 * nothing while the box is covered.
 */
const BLOCKS = new Set([
  'address', 'blockquote', 'div', 'dd', 'dl', 'dt', 'figure', 'figcaption', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'hr', 'li', 'ol', 'p', 'pre', 'section', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'ul',
]);
const SKIPPED = new Set(['script', 'style', 'svg', 'template', 'button']);
/** CKEditor's own helpers inside the editable; their text is not the user's. */
const EDITOR_UI = '.ck-fake-selection-container, .ck-widget__type-around, .ck-widget__selection-handle';

/** The name of a code block's language. The box around the code, or its lines, may have such a data-tid too. */
function isCodeLabel(element: Element): boolean {
  return element.matches('[data-tid^="code-block"]') && !element.closest('pre, code') && !element.querySelector('pre, code');
}

/** Joiners stay inside a word: emoji sequences and some scripts need them. */
const INVISIBLE = /[\u200b\u2060\ufeff]|(?<!\S)[\u200c\u200d]|[\u200c\u200d](?!\S)/g;

const EMOJI = '[itemtype*="Emoji" i]';

export function isEmojiImage(image: Element): boolean {
  return image.closest(EMOJI) !== null;
}

/** One line per paragraph, "" when nothing is visible. */
export function readComposerText(editor: Element): string {
  const lines: string[] = [];
  /** The line being filled; null between blocks. */
  let line: string | null = null;
  let prefix = '';

  const add = (text: string): void => {
    if (line === null) {
      line = prefix;
      prefix = '';
    }
    line += text;
  };
  const endLine = (): void => {
    if (line !== null) lines.push(line);
    line = null;
  };

  const walk = (node: Node): void => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = (node.nodeValue ?? '').replace(/[\r\n\u00a0]/g, ' ');
      // White space between two blocks is markup, not text.
      if (line !== null || text.trim() !== '') add(text);
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const element = node as Element;
    const tag = element.localName;
    if (SKIPPED.has(tag) || element.matches(EDITOR_UI) || isCodeLabel(element)) return;
    if (tag === 'br') {
      if (!element.hasAttribute('data-cke-filler')) add('\n');
      return;
    }
    if (tag === 'img') {
      if (isEmojiImage(element)) add(element.getAttribute('alt') ?? '');
      return;
    }
    const block = BLOCKS.has(tag);
    if (block) {
      endLine();
      if (tag === 'li') prefix = '- ';
      // An empty paragraph is an empty line; a block that only holds other blocks is no line.
      if (!Array.from(element.children).some((child) => BLOCKS.has(child.localName))) add('');
    }
    element.childNodes.forEach(walk);
    if (block) endLine();
  };

  editor.childNodes.forEach(walk);
  endLine();
  const text = lines.join('\n').replace(INVISIBLE, '');
  return text.trim() === '' ? '' : text;
}
