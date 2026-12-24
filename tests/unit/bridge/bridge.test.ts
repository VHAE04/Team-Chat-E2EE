// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installBridge } from '../../../src/bridge/bridge';
import { BRIDGE_REQUEST, BRIDGE_RESPONSE, BRIDGE_TARGET_ATTR } from '../../../src/shared/bridge';
import { encryptedWire } from '../../../src/shared/wire';
import { attachFakeEditor, type FakeEditor } from './fake-editor';

const WIRE = encryptedWire('QUJD');
const NO_MODEL = { getData: (): string => '', setData: (): void => undefined };

let stop: () => void;
let element: HTMLElement;
let editor: FakeEditor;

/** Sends a raw detail and returns the parsed answers that came back before dispatchEvent returned. */
function raw(detail: unknown): { id: string; ok: boolean; reason?: string }[] {
  const answers: { id: string; ok: boolean; reason?: string }[] = [];
  const listener = (event: Event): void => void answers.push(JSON.parse((event as CustomEvent<string>).detail));
  document.addEventListener(BRIDGE_RESPONSE, listener);
  document.dispatchEvent(new CustomEvent(BRIDGE_REQUEST, { detail }));
  document.removeEventListener(BRIDGE_RESPONSE, listener);
  return answers;
}

function ask(op: string, text?: string, target = 't1') {
  const [answer] = raw(JSON.stringify({ id: 'r1', op, target, text }));
  return answer;
}

beforeEach(() => {
  element = document.createElement('div');
  element.setAttribute(BRIDGE_TARGET_ATTR, 't1');
  document.body.replaceChildren(element);
  editor = attachFakeEditor(element);
  stop = installBridge(document);
});
afterEach(() => stop());

describe('bridge in the page', () => {
  it('answers a probe with the id of the request', () => {
    expect(ask('probe')).toEqual({ id: 'r1', ok: true });
  });

  it('writes one paragraph per line through the model, in place of what was there', () => {
    editor.setData('<p>one</p><p>two</p><p>three</p>');
    editor.changes.length = 0;
    expect(ask('write', WIRE)?.ok).toBe(true);
    expect(Array.from(element.children, (child) => [child.localName, child.textContent])).toEqual(
      WIRE.split('\n').map((line) => ['p', line]),
    );
    expect(editor.changes).toEqual(['model.change']);
  });

  it('empties the box with stash and puts everything back, once', () => {
    editor.setData('<p>one</p><p>two</p>');
    expect(ask('stash')?.ok).toBe(true);
    expect(element.textContent).toBe('');
    ask('write', WIRE);
    expect(ask('restore')?.ok).toBe(true);
    expect(editor.getData()).toBe('<p>one</p><p>two</p>');
    editor.setData('');
    expect(ask('restore')?.ok).toBe(false);
    expect(editor.getData()).toBe('');
  });

  it('remembers nothing of what write replaces: only stash is about the draft', () => {
    editor.setData('<p>draft</p>');
    ask('write', WIRE);
    expect(ask('restore')?.ok).toBe(false);
    expect(element.textContent).toBe(WIRE.replace('\n', ''));
  });

  it.each([
    ['ours', WIRE],
    ['ours in the form of 1.0.x', '<@@#@!#$@>E1QUJD'],
  ])('keeps the draft when the box holds a leftover message: %s', (_name, leftover) => {
    editor.setData('<p>draft</p>');
    ask('stash');
    ask('write', leftover);
    ask('stash');
    ask('write', WIRE);
    ask('restore');
    expect(editor.getData()).toBe('<p>draft</p>');
  });

  it('forgets an older draft when the box is empty at the next stash', () => {
    editor.setData('<p>for Ann</p>');
    for (let round = 0; round < 2; round++) {
      ask('stash');
      ask('write', WIRE);
      ask('clear');
    }
    expect(ask('restore')?.ok).toBe(false);
    expect(editor.getData()).toBe('');
  });

  it('clears the box', () => {
    editor.setData('<p>draft</p>');
    expect(ask('clear')?.ok).toBe(true);
    expect(element.textContent).toBe('');
  });

  it.each([
    ['no JSON', '{'],
    ['no string', 42],
    ['null', 'null'],
    ['no id', JSON.stringify({ op: 'clear', target: 't1' })],
    ['an unknown operation', JSON.stringify({ id: 'r1', op: 'drop', target: 't1' })],
    ['a target that is a selector', JSON.stringify({ id: 'r1', op: 'clear', target: 't1"],*[x="' })],
    ['an absent target', JSON.stringify({ id: 'r1', op: 'clear', target: 'other' })],
    ['write without text', JSON.stringify({ id: 'r1', op: 'write', target: 't1' })],
    ['write with an empty text', JSON.stringify({ id: 'r1', op: 'write', target: 't1', text: '' })],
    ['an operation of an older version', JSON.stringify({ id: 'r1', op: 'replace', target: 't1', text: 'x' })],
  ])('refuses a request with %s and changes nothing', (_name, detail) => {
    editor.setData('<p>draft</p>');
    const answers = raw(detail);
    expect(answers).toHaveLength(1);
    expect(answers[0]?.ok).toBe(false);
    expect(editor.getData()).toBe('<p>draft</p>');
  });

  it.each([
    ['no editor', undefined],
    ['an editor without a model', NO_MODEL],
    ['an editor without a root', { ...NO_MODEL, model: { change: () => undefined, document: { getRoot: () => null } } }],
  ])('refuses to write with %s', (_name, instance) => {
    Object.assign(element, { ckeditorInstance: instance });
    expect(ask('write', WIRE)?.ok).toBe(false);
  });

  it('survives an editor that throws', () => {
    Object.defineProperty(element, 'ckeditorInstance', { get: () => { throw new Error('boom'); }, configurable: true });
    expect(ask('probe')).toMatchObject({ id: 'r1', ok: false });
  });

  it('does not empty a box whose draft it could not read', () => {
    editor.setData('<p>draft</p>');
    const getData = editor.getData;
    editor.getData = () => { throw new Error('boom'); };
    expect(ask('stash')?.ok).toBe(false);
    editor.getData = () => undefined as unknown as string;
    expect(ask('stash')?.ok).toBe(false);
    editor.getData = getData;
    expect(editor.getData()).toBe('<p>draft</p>');
  });

  it('keeps working after the page replaces JSON and CustomEvent', () => {
    const { parse, stringify } = JSON;
    const Original = globalThis.CustomEvent;
    const request = stringify({ id: 'r1', op: 'probe', target: 't1' });
    let detail = '';
    const listener = (event: Event): void => void (detail = (event as CustomEvent<string>).detail);
    document.addEventListener(BRIDGE_RESPONSE, listener);
    const broken = (): never => { throw new Error('replaced'); };
    JSON.parse = broken;
    JSON.stringify = broken;
    vi.stubGlobal('CustomEvent', broken);
    try {
      document.dispatchEvent(new Original(BRIDGE_REQUEST, { detail: request }));
    } finally {
      Object.assign(JSON, { parse, stringify });
      vi.unstubAllGlobals();
      document.removeEventListener(BRIDGE_RESPONSE, listener);
    }
    expect(parse(detail)).toEqual({ id: 'r1', ok: true });
  });

  it('leaves no globals behind when loaded as a script', async () => {
    const before = Object.getOwnPropertyNames(globalThis);
    await import('../../../src/bridge/index');
    expect(Object.getOwnPropertyNames(globalThis).filter((name) => !before.includes(name))).toEqual([]);
    expect(ask('probe')?.ok).toBe(true);
  });
});
