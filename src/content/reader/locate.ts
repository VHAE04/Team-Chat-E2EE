import { LEGACY_MARKER, MARKER } from '../../shared/constants';
import { LONGEST_MARKER, normalizeWireText, startsWithMarker, wireLines } from '../../shared/wire';
import { SEL } from '../teams/selectors';

export const HOST_TAG = 'tce-message';

/** Where the encrypted text of one message sits in Teams' markup. */
export interface TextPlace {
  /** Elements that hold nothing but the message's own text, or belong to its code block. */
  hide: Set<Element>;
  /** Elements with the text directly in them, next to something that must stay visible. */
  bare: Set<Element>;
  /** The last node with text; our host goes right after it. */
  last: ChildNode;
}

/**
 * Quoted messages, our own hosts and Teams' buttons, such as "See more": their text is not the
 * message's own. What Teams writes around code, such as its language, does count as own text: which
 * elements hold the code and which only its label is not certain, and parseWire() finds the code between.
 */
function isForeign(element: Element): boolean {
  return element.localName.startsWith('tce-') || element.localName === 'button' || element.matches(SEL.quotedMessage);
}

/** Parts of a code block; matters for those without text, such as a box with a button or an empty block. */
const BLOCK_PART = `pre, code, ${SEL.codeBlockLabel}, [itemtype*="CodeBlockEditor"]`;
const ABOUT_CODE = /copy|code|sao chép/i;

/** An empty paragraph, which Teams' editor puts around code blocks. */
function isBlank(element: Element): boolean {
  return element.localName === 'p' && !element.querySelector(':not(br)');
}

/** A button for the code, not one for the message, such as "See more". `code` is where the code is. */
function isCodeButton(button: Element, code: Element): boolean {
  if (button.compareDocumentPosition(code) & Node.DOCUMENT_POSITION_FOLLOWING) return true;
  const text = button.textContent.trim();
  const names = ['data-tid', 'aria-label', 'title'].map((name) => button.getAttribute(name) ?? '');
  return text === '' || ABOUT_CODE.test([text, ...names].join(' '));
}

/** True for an element without text that would be left over when the code block beside it is hidden. */
function belongsToCode(element: Element, code: Element): boolean {
  if (element.matches(BLOCK_PART) || element.querySelector(BLOCK_PART) || isBlank(element)) return true;
  const buttons = element.localName === 'button' ? [element] : [...element.querySelectorAll('button')];
  return buttons.length > 0 && buttons.every((button) => isCodeButton(button, code));
}

/** Visits the message's own text nodes in order until `visit` returns false. */
function walkOwnText(parent: Node, visit: (text: string) => boolean): boolean {
  for (let node = parent.firstChild; node; node = node.nextSibling) {
    if (node instanceof Text) {
      if (!visit(node.data)) return false;
    } else if (node instanceof Element && !isForeign(node)) {
      if (!walkOwnText(node, visit)) return false;
    }
  }
  return true;
}

/**
 * The message's own text without spaces, with what Teams writes around code. Null when it does not
 * start with the marker.
 */
export function markedText(content: Element): string | null {
  // Most messages are not ours: read no more of them than the length of the marker.
  let head = '';
  walkOwnText(content, (text) => {
    head = normalizeWireText(head + text);
    return head.length < LONGEST_MARKER;
  });
  if (!startsWithMarker(head)) return null;

  const parts: string[] = [];
  walkOwnText(content, (text) => {
    parts.push(text);
    return true;
  });
  return normalizeWireText(parts.join(''));
}

function hasOwnText(element: Element): boolean {
  return !walkOwnText(element, (text) => normalizeWireText(text) === '');
}

/** Null when there is no text at all. */
export function locateText(content: Element): TextPlace | null {
  const hide = new Set<Element>();
  const bare = new Set<Element>();
  let last: ChildNode | null = null;

  const code = [...content.querySelectorAll('pre, code')].find((element) => !element.closest(SEL.quotedMessage));

  const visit = (parent: Element): void => {
    for (const node of parent.childNodes) {
      if (node instanceof Text) {
        if (normalizeWireText(node.data) === '') continue;
        bare.add(parent);
        last = node;
      } else if (!(node instanceof Element) || node.localName.startsWith('tce-') || node.matches(SEL.quotedMessage)) {
        continue;
      } else if (!isForeign(node) && hasOwnText(node)) {
        if (node.querySelector(SEL.quotedMessage)) {
          visit(node);
        } else {
          hide.add(node);
          last = node;
        }
      } else if (code && last && !node.querySelector(SEL.quotedMessage) && belongsToCode(node, code)) {
        hide.add(node);
      }
    }
  };
  visit(content);
  return last && { hide, bare, last };
}

/** What people write is in these; Teams' own parts around a code block are in others. */
const WRITTEN = 'p, h1, h2, h3, h4, h5, h6, ul, ol, table, blockquote, pre';

/**
 * What the sender wrote in the same message besides the encrypted text of `wire`. It gets hidden with
 * it, so the reader has to be told. "" for a message as this extension sends it.
 */
export function textBesideWire({ hide }: TextPlace, wire: string): string {
  const { code } = wireLines(wire);
  // An old message is one text without the braces.
  const spellings = [code, code.replace(/[{}]/g, '')];
  const rest: string[] = [];
  let found = false;
  for (const element of hide) {
    if (!element.matches(WRITTEN)) continue;
    let text = element.textContent ?? '';
    const holdsWire: boolean = !found && spellings.some((spelling) => spelling !== '' && normalizeWireText(text).includes(spelling));
    // Line numbers in a code block are Teams'.
    if (holdsWire && element.matches('pre')) {
      found = true;
      continue;
    }
    for (const part of [MARKER, LEGACY_MARKER, ...(found ? [] : spellings)]) text = text.replace(part, '');
    found ||= holdsWire;
    if (normalizeWireText(text) !== '') rest.push(text.trim());
  }
  return rest.join('\n');
}

export function bubbleOf(content: Element): Element | null {
  return content.closest(SEL.messageBubble);
}

/**
 * The element that stands for the whole message `element` is part of. Teams' markup may nest two
 * elements that both look like the content, and a quoted message can contain one as well.
 */
function outermost(element: Element): Element {
  const bubble = bubbleOf(element);
  let found = element;
  for (;;) {
    const outer: Element | null = found.parentElement?.closest(SEL.messageContent) ?? null;
    if (!outer || bubbleOf(outer) !== bubble) return found;
    found = outer;
  }
}

/** All message contents in `root`, and the one `root` is in. */
export function findContents(root: Element | Document): Set<Element> {
  const found = new Set<Element>();
  const add = (element: Element): void => {
    const content = outermost(element);
    // A part of the page whose id happens to look like a message's, with messages in it.
    if (!bubbleOf(content) && content.querySelector(SEL.messageBubble)) return;
    found.add(content);
  };
  if (root instanceof Element) {
    const around = root.closest(SEL.messageContent);
    if (around) add(around);
  }
  for (const element of root.querySelectorAll(SEL.messageContent)) add(element);
  return found;
}

/** True while the message is open in an editor: marking nodes there would damage what is being written. */
export function isBeingEdited(content: Element): boolean {
  const editable = '[contenteditable="true"]';
  return content.closest(editable) !== null || content.querySelector(editable) !== null;
}
