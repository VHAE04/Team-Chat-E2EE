import {
  BRIDGE_REQUEST,
  BRIDGE_RESPONSE,
  BRIDGE_TARGET_ATTR,
  type BridgeRequest,
  type BridgeResponse,
} from '../shared/bridge';
import { startsWithMarker } from '../shared/wire';

/** The few parts of CKEditor 5 used here. None of them is guaranteed to be there. */
interface ModelWriter {
  createRangeIn(root: unknown): unknown;
  remove(range: unknown): void;
  createElement(name: string): unknown;
  insertText(text: string, parent: unknown): void;
  insert(node: unknown, parent: unknown, offset: number): void;
  setSelection(node: unknown, offset: 'end'): void;
}

interface EditorApi {
  model: {
    change(callback: (writer: ModelWriter) => void): void;
    document: { getRoot(): object | null };
  };
  getData(): string;
  setData(data: string): void;
}

const TARGET = /^[\w-]{1,64}$/;

/** Answers bridge requests on `doc`. Returns the function that stops it. */
export function installBridge(doc: Document): () => void {
  // The page may replace these later; the ones taken at document_start are the browser's own.
  const { parse, stringify } = JSON;
  const PageEvent = CustomEvent;
  const dispatch = doc.dispatchEvent.bind(doc);
  const find = doc.querySelector.bind(doc);

  /** What "stash" removed, per editor, until "restore" puts it back. */
  const saved = new WeakMap<object, string>();

  function readRequest(event: Event): Partial<BridgeRequest> {
    try {
      const value: unknown = parse((event as CustomEvent<string>).detail);
      return typeof value === 'object' && value !== null ? value : {};
    } catch {
      return {};
    }
  }

  function run({ op, target, text }: Partial<BridgeRequest>): string | null {
    if (typeof target !== 'string' || !TARGET.test(target)) return 'bad-request';
    const element = find(`[${BRIDGE_TARGET_ATTR}="${target}"]`);
    if (!element) return 'no-target';
    const editor = editorOf(element);
    if (!editor) return 'no-editor';

    switch (op) {
      case 'probe':
        return null;
      case 'stash':
        remember(editor, element);
        editor.setData('');
        return null;
      case 'write':
        if (typeof text !== 'string' || text === '') return 'bad-request';
        replaceContent(editor, text);
        return null;
      case 'clear':
        editor.setData('');
        return null;
      case 'restore': {
        const data = saved.get(editor);
        if (data === undefined) return 'nothing-saved';
        editor.setData(data);
        saved.delete(editor);
        return null;
      }
      default:
        return 'bad-request';
    }
  }

  function remember(editor: EditorApi, element: Element): void {
    const data = editor.getData();
    if (typeof data !== 'string') throw new TypeError('Unexpected editor data');
    // An editor can be reused for the next chat: text saved earlier must not turn up there.
    if (data.trim() === '') saved.delete(editor);
    // Our own message is a leftover of a failed send; what was saved before it still counts.
    else if (!startsWithMarker(element.textContent ?? '')) saved.set(editor, data);
  }

  function onRequest(event: Event): void {
    const request = readRequest(event);
    const id = typeof request.id === 'string' ? request.id : '';
    let reason: string | null;
    try {
      reason = id === '' ? 'bad-request' : run(request);
    } catch {
      reason = 'exception';
    }
    const response: BridgeResponse = reason === null ? { id, ok: true } : { id, ok: false, reason };
    dispatch(new PageEvent(BRIDGE_RESPONSE, { detail: stringify(response) }));
  }

  doc.addEventListener(BRIDGE_REQUEST, onRequest);
  return () => doc.removeEventListener(BRIDGE_REQUEST, onRequest);
}

function editorOf(element: Element): EditorApi | null {
  const editor = (element as { ckeditorInstance?: Partial<EditorApi> }).ckeditorInstance;
  const usable =
    typeof editor?.model?.change === 'function' &&
    typeof editor.model.document?.getRoot === 'function' &&
    typeof editor.getData === 'function' &&
    typeof editor.setData === 'function';
  return usable ? (editor as EditorApi) : null;
}

/** Goes through the model, as typing does, because Teams follows the editor's change events. */
function replaceContent(editor: EditorApi, text: string): void {
  const root = editor.model.document.getRoot();
  if (!root) throw new TypeError('Editor without a root');
  editor.model.change((writer) => {
    writer.remove(writer.createRangeIn(root));
    text.split('\n').forEach((line, index) => {
      const paragraph = writer.createElement('paragraph');
      writer.insertText(line, paragraph);
      writer.insert(paragraph, root, index);
      writer.setSelection(paragraph, 'end');
    });
  });
}
