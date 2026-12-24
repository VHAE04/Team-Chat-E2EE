/** Teams' page as docs/teams-dom.md describes it, reduced to what the adapter looks at. */
import { h } from '../../../src/content/ui/dom';
import { encryptedWire } from '../../../src/shared/wire';

export const ANN = '19:aaaa_bbbb@unq.gbl.spaces';
export const BOB = '19:cccc_dddd@unq.gbl.spaces';
export const WIRE = encryptedWire('QUJDREVG');
/** The same as versions 1.0.x wrote it. */
export const OLD_WIRE = '<@@#@!#$@>E1QUJDREVG';

export interface ChatOptions {
  header?: string | null;
  tab?: string | null;
  button?: string | null;
  title?: string | null;
}

export interface Chat {
  header: HTMLElement;
  tab: HTMLElement;
  title: HTMLElement;
  list: HTMLElement;
  area: HTMLElement;
  footer: HTMLElement;
  editor: HTMLElement;
  button: HTMLButtonElement;
}

const tid = (value: string): { 'data-tid': string } => ({ 'data-tid': value });

export function buildFooter(threadId: string | null = null): Pick<Chat, 'footer' | 'editor' | 'button'> {
  const editor = h('div', { attrs: { ...tid('ckeditor'), role: 'textbox', contenteditable: 'true', tabindex: 0 } }, h('p'));
  const button = h('button', { attrs: { ...tid('newMessageCommands-send'), 'data-track-thread-id': threadId } });
  const footer = h('div', { attrs: tid('chat-pane-compose-message-footer') }, editor, button);
  return { footer, editor, button };
}

/** Shows one chat; every source names it unless the options say otherwise (null leaves a source out). */
export function showChat(id: string, options: ChatOptions = {}): Chat {
  const { header: headerId = id, tab: tabId = id, button: buttonId = id, title: name = 'Ann Lee' } = options;
  const title = h('h2', { attrs: tid('chat-title'), text: name ?? '' });
  const tab = h('button', { attrs: { ...tid('tab-item-com.microsoft.chattabs.chat'), value: tabId } });
  const header = h('div', { attrs: { id: headerId === null ? null : `chat-header-${headerId}` } }, name === null ? null : title, tab);
  const list = h('div', { attrs: tid('message-pane-list-viewport') });
  const parts = buildFooter(buttonId);
  const area = h('div', { attrs: tid('message-pane-footer') }, parts.footer);
  document.title = '';
  document.body.replaceChildren(header, list, area);
  return { header, tab, title, list, area, ...parts };
}

export function message(mid: string, text: string): HTMLElement {
  return h('div', { attrs: tid('chat-pane-item') },
    h('div', { attrs: { ...tid('chat-pane-message'), 'data-mid': mid } },
      h('div', { attrs: { id: `content-${mid}`, 'data-message-content': '' } }, h('p', { text }))));
}
