/** Small helpers to build our own elements. Nothing here ever parses HTML from a string. */

export type Child = Node | string | null | undefined | false;

export interface ElementProps {
  class?: string;
  /** Stable name of an element, for our own lookups and for tests. */
  ref?: string;
  text?: string;
  title?: string;
  type?: string;
  /** Any other attribute; false or null leaves it out. */
  attrs?: Record<string, string | number | boolean | null | undefined>;
  on?: { [K in keyof HTMLElementEventMap]?: (event: HTMLElementEventMap[K]) => void };
}

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: ElementProps = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const element: HTMLElement = document.createElement(tag);
  if (props.class) element.className = props.class;
  if (props.ref) element.setAttribute('data-ref', props.ref);
  if (props.title) element.title = props.title;
  if (props.type) element.setAttribute('type', props.type);
  if (props.text !== undefined) element.textContent = props.text;
  for (const [name, value] of Object.entries(props.attrs ?? {})) {
    if (value === false || value === null || value === undefined) continue;
    element.setAttribute(name, value === true ? '' : String(value));
  }
  for (const [type, listener] of Object.entries(props.on ?? {})) {
    element.addEventListener(type, listener as EventListener);
  }
  append(element, children);
  return element as HTMLElementTagNameMap[K];
}

export function append(parent: Node, children: readonly Child[]): void {
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    parent.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
  }
}

/** Finds an element made with `ref`. Throws when it is missing, which is always a bug of ours. */
export function byRef<T extends HTMLElement = HTMLElement>(root: ParentNode, ref: string): T {
  const element = root.querySelector<T>(`[data-ref="${ref}"]`);
  if (!element) throw new Error(`Missing element with ref "${ref}"`);
  return element;
}

const roots = new WeakMap<Element, ShadowRoot>();

/**
 * Creates one of our elements in the page with a closed shadow root. The page's styles and its
 * ordinary code do not get in, so Teams does not pick up decrypted or typed text. It is no wall
 * against a script made to spy on this extension: selected text, for one, can be read from outside.
 */
export function createHost(tagName: `tce-${string}`, css: string): { host: HTMLElement; root: ShadowRoot } {
  const host = document.createElement(tagName);
  // Page translation sends the text it finds to a server.
  host.setAttribute('translate', 'no');
  const root = host.attachShadow({ mode: 'closed' });
  roots.set(host, root);
  addStyles(root, css);
  // The page's click handlers must not react to clicks on our controls.
  for (const type of ['click', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'dblclick'] as const) {
    host.addEventListener(type, (event) => event.stopPropagation());
  }
  return { host, root };
}

/** The closed shadow root of one of our own hosts. The page has no access to this function. */
export function shadowRootOf(host: Element): ShadowRoot | null {
  return roots.get(host) ?? null;
}

function addStyles(root: ShadowRoot, css: string): void {
  try {
    // Constructed style sheets are not subject to the page's Content-Security-Policy.
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    root.adoptedStyleSheets = [sheet];
    if (root.adoptedStyleSheets.length === 1) return;
  } catch {
    // jsdom, used by the unit tests, has no constructed style sheets.
  }
  const style = document.createElement('style');
  style.textContent = css;
  root.appendChild(style);
}
