import { Autoformat, Bold, CodeBlock, Essentials, InlineEditor, Italic, Link, List, Paragraph } from 'ckeditor5';
import { createElement, useLayoutEffect, useRef, useState } from 'react';
import { post } from './api';
import { faultyPaste, TeamsCodeBlock, type PasteFaults } from './editor-plugins';
import { toStoredHtml, type MockHooks } from './protocol';

/** How the editor differs from the one Teams has; set once for the page. */
export interface EditorOptions {
  codeBlocks: boolean;
  paste: PasteFaults;
}

interface ComposerProps {
  /** The chat the box belongs to; may lag behind the header. */
  chatId: string;
  drafts: Map<string, string>;
  ignoreClicks: number;
  editorOptions: EditorOptions;
  hooks: MockHooks;
  onSent: () => void;
}

export function Composer({ chatId, drafts, ignoreClicks, editorOptions, hooks, onSent }: ComposerProps) {
  const [files, setFiles] = useState<string[]>([]);
  const [sentOnce, setSentOnce] = useState(false);
  const [ready, setReady] = useState(false);
  const viewport = useRef<HTMLDivElement>(null);
  const editor = useRef<InlineEditor | null>(null);
  const loading = useRef(false);
  const current = useRef({ chatId, files });
  current.current = { chatId, files };

  const send = () => {
    const instance = editor.current;
    if (!instance) return;
    const html = toStoredHtml(instance.getData(), () => crypto.randomUUID());
    const now = current.current;
    if (html === '' && now.files.length === 0) return;
    void post('/api/messages', { chatId: now.chatId, html, files: now.files }).then(onSent);
    instance.setData('');
    setFiles([]);
    setSentOnce(true);
  };
  const sendRef = useRef(send);
  sendRef.current = send;

  useLayoutEffect(() => {
    const parent = viewport.current;
    if (!parent) return;
    const source = document.createElement('div');
    parent.prepend(source);
    let gone = false;
    void InlineEditor.create(source, {
      licenseKey: 'GPL',
      plugins: [
        ...[Essentials, Paragraph, Bold, Italic, Link, List, Autoformat],
        ...(editorOptions.codeBlocks ? [CodeBlock, TeamsCodeBlock] : []),
        ...(editorOptions.paste.delay > 0 || editorOptions.paste.twice ? [faultyPaste(editorOptions.paste)] : []),
      ],
      toolbar: [],
      placeholder: 'Type a message',
    }).then((instance) => {
      if (gone) return void instance.destroy();
      instance.editing.view.change((writer) => {
        const root = instance.editing.view.document.getRoot();
        if (root) writer.setAttribute('data-tid', 'ckeditor', root);
      });
      instance.editing.view.document.on(
        'keydown',
        (event, data: { keyCode: number; shiftKey: boolean; preventDefault(): void }) => {
          if (data.keyCode !== 13 || data.shiftKey) return;
          data.preventDefault();
          event.stop();
          sendRef.current();
        },
        { priority: 'high' },
      );
      instance.model.document.on('change:data', () => {
        if (loading.current) return;
        const html = instance.getData();
        drafts.set(current.current.chatId, html);
        void post('/api/drafts', { chatId: current.current.chatId, html });
      });
      editor.current = instance;
      setReady(true);
    });
    return () => {
      gone = true;
      void editor.current?.destroy();
    };
  }, [drafts, editorOptions]);

  // One editor serves every chat: changing chats swaps its content.
  useLayoutEffect(() => {
    const instance = editor.current;
    if (!instance) return;
    loading.current = true;
    instance.setData(drafts.get(chatId) ?? '');
    loading.current = false;
    setFiles([]);
    instance.editing.view.focus();
  }, [chatId, drafts, ready]);

  const clickSend = () => {
    if (hooks.ignoredClicks < ignoreClicks) hooks.ignoredClicks++;
    else send();
  };

  return (
    <div data-tid="chat-pane-compose-message-footer" className="compose">
      <div data-tid="simplified-formatting-toolbar" />
      <div data-tid="compose-editor-viewport" ref={viewport}>
        {createElement('editor-critique-card')}
        {createElement('editor-undo-card')}
        {createElement('editor-aria-handler')}
      </div>
      {files.length > 0 && (
        <div data-tid="file-well">
          {files.map((name) => (
            <div key={name} role="group" data-tid={`file-chiclet-${name}`}>
              <span>{name}</span>
              <button
                type="button"
                data-tid="file-chiclet-close"
                aria-label="Remove file"
                onClick={() => setFiles((list) => list.filter((other) => other !== name))}
              >
                x
              </button>
            </div>
          ))}
        </div>
      )}
      <div data-tid="simplified-compose-bottom-toolbar" className="tools">
        <button
          type="button"
          data-tid="newMessageCommands-FilePicker"
          aria-label="Attach file"
          onClick={() => setFiles((list) => [...list, `report-${list.length + 1}.pdf`])}
        >
          +
        </button>
        <div role="toolbar" aria-label="Send">
          <button
            type="button"
            data-tid={sentOnce ? 'sendMessageCommands-send' : 'newMessageCommands-send'}
            data-track-thread-id={chatId}
            aria-label="Send"
            onClick={clickSend}
          >
            {'>'}
          </button>
        </div>
      </div>
    </div>
  );
}
