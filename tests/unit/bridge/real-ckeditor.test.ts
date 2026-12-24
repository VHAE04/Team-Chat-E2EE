// @vitest-environment jsdom
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { installBridge } from '../../../src/bridge/bridge';
import { readComposerText } from '../../../src/content/teams/composer-text';
import { createEditorBridge } from '../../../src/content/teams/editor-bridge';
import { encryptedWire } from '../../../src/shared/wire';

const WIRE = encryptedWire(`${'Ab+/'.repeat(500)}==`);
const DRAFT = '<p>Chào <strong>bạn</strong></p><p>dòng&nbsp; hai</p>';

interface RealEditor {
  ui: { view: { editable: { element: HTMLElement } } };
  model: { document: { on(event: string, callback: () => void): void } };
  getData(): string;
  setData(data: string): void;
  destroy(): Promise<unknown>;
}
interface CkEditorModule {
  InlineEditor: { create(source: HTMLElement, config: object): Promise<RealEditor> };
  Essentials: unknown;
  Paragraph: unknown;
  Bold: unknown;
}
/** Not a literal in import(): CKEditor's typings extend the global DOM types of the whole project. */
const CKEDITOR: string = 'ckeditor5';

let editor: RealEditor;
let element: HTMLElement;
let stop: () => void;
const bridge = createEditorBridge(document);

beforeAll(async () => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  const ck = (await import(/* @vite-ignore */ CKEDITOR)) as CkEditorModule;
  const source = document.body.appendChild(document.createElement('div'));
  editor = await ck.InlineEditor.create(source, { licenseKey: 'GPL', plugins: [ck.Essentials, ck.Paragraph, ck.Bold] });
  element = editor.ui.view.editable.element;
  stop = installBridge(document);
}, 60_000);
afterAll(async () => {
  stop();
  await editor.destroy();
  vi.unstubAllGlobals();
});
beforeEach(() => editor.setData(DRAFT));

it('writes the exact text as plain text into CKEditor 5 and announces the change', () => {
  const onChange = vi.fn();
  editor.model.document.on('change:data', onChange);
  expect(bridge.probe(element)).toBe(true);
  expect(bridge.write(element, WIRE)).toBe(true);
  expect(readComposerText(element)).toBe(WIRE);
  expect(element.querySelector('strong')).toBeNull();
  expect(onChange).toHaveBeenCalled();
});

it('restores the draft with its formatting', () => {
  const before = editor.getData();
  expect(bridge.stash(element)).toBe(true);
  expect(readComposerText(element)).toBe('');
  bridge.write(element, WIRE);
  bridge.clear(element);
  expect(readComposerText(element)).toBe('');
  expect(bridge.restore(element)).toBe(true);
  expect(editor.getData()).toBe(before);
  expect(readComposerText(element)).toBe('Chào bạn\ndòng  hai');
});
