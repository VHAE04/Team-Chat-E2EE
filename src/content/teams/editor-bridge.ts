import {
  BRIDGE_REQUEST,
  BRIDGE_RESPONSE,
  BRIDGE_TARGET_ATTR,
  type BridgeOp,
  type BridgeRequest,
  type BridgeResponse,
} from '../../shared/bridge';

/**
 * Teams' editor API, reached through bridge.js. True only means that the page's side said it did
 * the job; the page can forge that, so check the box itself before relying on it.
 */
export interface EditorBridge {
  probe(editor: HTMLElement): boolean;
  /** Empties the editor and remembers what the user had typed, with its formatting. */
  stash(editor: HTMLElement): boolean;
  /** Replaces everything in the editor with `text`, one paragraph per line. */
  write(editor: HTMLElement, text: string): boolean;
  clear(editor: HTMLElement): boolean;
  /** Puts back what `stash` remembered; false when there was nothing. */
  restore(editor: HTMLElement): boolean;
}

export function createEditorBridge(doc: Document): EditorBridge {
  function call(editor: HTMLElement, op: BridgeOp, text?: string): boolean {
    const request: BridgeRequest = { id: randomId(), op, target: randomId(), text };
    let ok = false;
    const onResponse = (event: Event): void => {
      const response = readResponse(event);
      if (response?.id === request.id) ok = response.ok === true;
    };
    doc.addEventListener(BRIDGE_RESPONSE, onResponse);
    editor.setAttribute(BRIDGE_TARGET_ATTR, request.target);
    try {
      doc.dispatchEvent(new CustomEvent(BRIDGE_REQUEST, { detail: JSON.stringify(request) }));
    } finally {
      editor.removeAttribute(BRIDGE_TARGET_ATTR);
      doc.removeEventListener(BRIDGE_RESPONSE, onResponse);
    }
    return ok;
  }

  return {
    probe: (editor) => call(editor, 'probe'),
    stash: (editor) => call(editor, 'stash'),
    write: (editor, text) => call(editor, 'write', text),
    clear: (editor) => call(editor, 'clear'),
    restore: (editor) => call(editor, 'restore'),
  };
}

function randomId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function readResponse(event: Event): Partial<BridgeResponse> | null {
  try {
    const value: unknown = JSON.parse((event as CustomEvent<string>).detail);
    return typeof value === 'object' && value !== null ? value : null;
  } catch {
    return null;
  }
}
