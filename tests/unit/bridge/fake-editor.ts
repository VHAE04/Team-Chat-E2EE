/** The part of CKEditor 5 that the bridge uses: a model of paragraphs and code blocks, rendered at once. */
export interface FakeEditor {
  model: unknown;
  getData(): string;
  setData(data: string): void;
  /** Every change so far, in the order it was made. */
  readonly changes: string[];
}

interface FakeBlock {
  text: string;
  code?: boolean;
}

export const encode = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const decode = (html: string): string => html.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

export function attachFakeEditor(element: HTMLElement, options: { frozen?: boolean } = {}): FakeEditor {
  let blocks: FakeBlock[] = [];
  const changes: string[] = [];

  const render = (): void => {
    element.replaceChildren(
      ...(blocks.length ? blocks : [{ text: '' } as FakeBlock]).map(({ text, code }) => {
        const block = document.createElement(code ? 'pre' : 'p');
        const inner = code ? block.appendChild(document.createElement('code')) : block;
        if (text) inner.textContent = text;
        else inner.appendChild(document.createElement('br')).setAttribute('data-cke-filler', 'true');
        return block;
      }),
    );
  };

  const root = {};
  const writer = {
    createRangeIn: (target: unknown) => target,
    remove: () => void (blocks = []),
    createElement: (): FakeBlock => ({ text: '' }),
    insertText: (text: string, parent: FakeBlock) => void (parent.text += text),
    insert: (node: FakeBlock, _parent: unknown, offset: number) => void blocks.splice(offset, 0, node),
    setSelection: () => undefined,
  };
  const editor: FakeEditor = {
    changes,
    model: {
      document: { getRoot: () => root },
      change(callback: (w: typeof writer) => void) {
        const before = blocks;
        callback(writer);
        if (options.frozen) blocks = before;
        changes.push('model.change');
        render();
      },
    },
    getData: () =>
      blocks.map(({ text, code }) => (code ? `<pre><code>${encode(text)}</code></pre>` : `<p>${encode(text)}</p>`)).join(''),
    setData(data) {
      blocks = [...data.matchAll(/<p>(.*?)<\/p>|<pre><code[^>]*>(.*?)<\/code><\/pre>/g)].map(([, text, code]) => ({
        text: decode(text ?? code ?? ''),
        code: code !== undefined,
      }));
      changes.push('setData');
      render();
    },
  };
  Object.assign(element, { ckeditorInstance: editor });
  render();
  return editor;
}
