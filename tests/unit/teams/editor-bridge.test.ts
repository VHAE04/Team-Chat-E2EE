// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createEditorBridge } from '../../../src/content/teams/editor-bridge';
import { BRIDGE_REQUEST, BRIDGE_RESPONSE, BRIDGE_TARGET_ATTR, type BridgeRequest } from '../../../src/shared/bridge';

let editor: HTMLElement;
let onRequest: (request: BridgeRequest) => void;
const listener = (event: Event): void => onRequest(JSON.parse((event as CustomEvent<string>).detail));
const respond = (detail: unknown): void =>
  void document.dispatchEvent(new CustomEvent(BRIDGE_RESPONSE, { detail }));

beforeEach(() => {
  editor = document.createElement('div');
  document.body.replaceChildren(editor);
  onRequest = () => undefined;
  document.addEventListener(BRIDGE_REQUEST, listener);
});
afterEach(() => document.removeEventListener(BRIDGE_REQUEST, listener));

describe('createEditorBridge', () => {
  it('marks the editor with a fresh random target for the length of the call only', () => {
    const targets: string[] = [];
    onRequest = (request) => {
      expect(editor.getAttribute(BRIDGE_TARGET_ATTR)).toBe(request.target);
      targets.push(request.target);
      respond(JSON.stringify({ id: request.id, ok: true }));
    };
    const bridge = createEditorBridge(document);
    expect(bridge.write(editor, 'x')).toBe(true);
    expect(bridge.probe(editor)).toBe(true);
    expect(new Set(targets).size).toBe(2);
    expect(editor.hasAttribute(BRIDGE_TARGET_ATTR)).toBe(false);
  });

  it('sends the operation and the text', () => {
    const seen: [string, string | undefined][] = [];
    onRequest = ({ op, text }) => void seen.push([op, text]);
    const bridge = createEditorBridge(document);
    bridge.probe(editor);
    bridge.stash(editor);
    bridge.write(editor, 'x\ny');
    bridge.clear(editor);
    bridge.restore(editor);
    expect(seen).toEqual([
      ['probe', undefined], ['stash', undefined], ['write', 'x\ny'], ['clear', undefined], ['restore', undefined],
    ]);
  });

  it.each([
    ['nobody answers', () => undefined],
    ['the answer is no', ({ id }: BridgeRequest) => respond(JSON.stringify({ id, ok: false }))],
    ['the answer belongs to another request', () => respond(JSON.stringify({ id: 'other', ok: true }))],
    ['the answer is not JSON', () => respond('{')],
    ['the answer is null', () => respond('null')],
    ['ok is not a boolean', ({ id }: BridgeRequest) => respond(JSON.stringify({ id, ok: 'yes' }))],
  ])('returns false when %s', (_name, answer) => {
    onRequest = answer;
    expect(createEditorBridge(document).clear(editor)).toBe(false);
    expect(editor.hasAttribute(BRIDGE_TARGET_ATTR)).toBe(false);
  });

  it('ignores an answer that comes after the call', () => {
    let id = '';
    onRequest = (request) => void (id = request.id);
    const result = createEditorBridge(document).probe(editor);
    respond(JSON.stringify({ id, ok: true }));
    expect(result).toBe(false);
  });
});
