import { LEGACY_MARKER, MARKER, PREVIEW_CHAT_PREFIX, SELF_CHAT_ID } from '../../shared/constants';
import { containsMarker, normalizeWireText } from '../../shared/wire';
import type {
  ComposerHandle,
  ConversationStatus,
  ConversationType,
  DiagnosticItem,
  TeamsPage,
} from '../contracts';
import { isEmojiImage, readComposerText } from './composer-text';
import { deleteContent } from './dom-edit';
import type { EditorBridge } from './editor-bridge';
import { CHAT_HEADER_ID_PREFIX, SEL, THREAD_ID_ATTR } from './selectors';
import { titleId } from './title-id';

export interface TeamsPageDeps {
  doc: Document;
  win: Window;
  bridge: EditorBridge;
}

const THREAD_ID = /^19:[^\s@]+@(thread\.v2|thread\.tacv2|thread\.skype|unq\.gbl\.spaces|p2p\.thread\.skype)$/;

const TYPE_BY_DOMAIN: Record<string, ConversationType> = {
  'thread.v2': 'group',
  'thread.tacv2': 'channel',
  'thread.skype': 'channel',
  'unq.gbl.spaces': 'direct',
  'p2p.thread.skype': 'direct',
};

const literally = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A marker with the encrypted text behind it, whole or cut off. */
const ENCRYPTED_TEXT = new RegExp(
  `${literally(MARKER)}\\s*(?:[EK]1\\{[^}\\s]*\\}?)?|${literally(LEGACY_MARKER)}\\S*`,
  'g',
);

/** One-to-one chats with and between personal accounts, although their domain is that of groups. */
const PERSONAL_DIRECT_PREFIX = '19:uni01_';

interface IdSource {
  /** Shown in the diagnostics. */
  name: string;
  ids: string[];
}

export function createTeamsPage({ doc, win, bridge }: TeamsPageDeps): TeamsPage {
  /**
   * Whether an element takes part in the page. Our own code makes Teams' box inert, transparent
   * and flat while encryption is on, so only display: none counts as gone.
   */
  function isRendered(element: Element): boolean {
    if (!element.isConnected) return false;
    for (let current: Element | null = element; current; current = current.parentElement) {
      if (win.getComputedStyle(current).display === 'none') return false;
    }
    return true;
  }

  function rendered(selector: string): HTMLElement[] {
    return Array.from(doc.querySelectorAll<HTMLElement>(selector)).filter(isRendered);
  }

  function composer(): ComposerHandle | null {
    for (const footer of doc.querySelectorAll<HTMLElement>(SEL.footer)) {
      const editor = footer.querySelector<HTMLElement>(SEL.editor);
      if (editor && isRendered(footer)) return { footer, editor };
    }
    return null;
  }

  function boxChatId(footer: Element): string | null {
    return validIds([footer.querySelector(SEL.sendButton)?.getAttribute(THREAD_ID_ATTR)])[0] ?? null;
  }

  function idSources(): IdSource[] {
    const footer = composer()?.footer;
    let inFooter: string[] = [];
    if (footer) {
      inFooter = validIds([boxChatId(footer)]);
      if (inFooter.length === 0) {
        const others = [footer, ...footer.querySelectorAll(`[${THREAD_ID_ATTR}]`)];
        inFooter = validIds(others.map((element) => element.getAttribute(THREAD_ID_ATTR)));
      }
    }
    const headers = rendered(SEL.chatHeader).map((header) => header.id.slice(CHAT_HEADER_ID_PREFIX.length));
    const tabs = rendered(SEL.chatTab).map((tab) => tab.getAttribute('value'));
    return [
      { name: 'nút gửi', ids: inFooter },
      { name: 'đầu cuộc chat', ids: validIds(headers) },
      { name: 'tab Chat', ids: validIds(tabs) },
    ].filter((source) => source.ids.length > 0);
  }

  function title(): string {
    for (const element of rendered(SEL.chatTitle)) {
      const text = collapse(element.textContent ?? '');
      if (text) return text;
    }
    return titleFromDocument(doc.title);
  }

  function statusFrom(sources: readonly IdSource[]): ConversationStatus {
    const ids = [...new Set(sources.flatMap((source) => source.ids))];
    const [id] = ids;
    if (ids.length > 1) return { kind: 'switching', ids };
    if (id?.startsWith(PREVIEW_CHAT_PREFIX)) return { kind: 'preview' };
    const name = title();
    if (id) return { kind: 'ready', id, title: name, type: typeOf(id) };
    if (name) {
      return { kind: 'ready', id: titleId(name), title: name, type: 'direct' };
    }
    return { kind: 'unknown' };
  }

  const composerText = ({ editor }: ComposerHandle): string => readComposerText(editor);

  function writtenText({ editor }: ComposerHandle): string {
    const copy = editor.cloneNode(true) as Element;
    for (const quote of copy.querySelectorAll(SEL.quotedMessage)) {
      if (containsMarker(quote.textContent ?? '')) quote.remove();
    }
    const text = readComposerText(copy);
    // For a quote in markup we do not know.
    return containsMarker(text) ? text.replace(ENCRYPTED_TEXT, '').trim() : text;
  }

  const holdsCode = ({ editor }: ComposerHandle, code: string): boolean =>
    Array.from(editor.querySelectorAll('pre, code')).some(
      (element) => normalizeWireText(element.textContent ?? '') === normalizeWireText(code),
    );

  const hasForeignImage = ({ editor }: ComposerHandle): boolean =>
    Array.from(editor.querySelectorAll('img')).some((image) => !isEmojiImage(image));

  function clearComposer(handle: ComposerHandle): boolean {
    const isEmpty = (): boolean => composerText(handle) === '' && !handle.editor.querySelector('img');
    bridge.clear(handle.editor);
    if (!isEmpty()) deleteContent(handle.editor);
    return isEmpty();
  }

  function describeChat(): Omit<DiagnosticItem, 'name'> {
    const sources = idSources();
    const status = statusFrom(sources);
    switch (status.kind) {
      case 'ready':
        return sources.length > 0
          ? { ok: true, detail: `Lấy từ ${sources.map((source) => source.name).join(', ')}` }
          : { ok: true, detail: 'Trang không ghi mã, đang dùng tên cuộc chat' };
      case 'switching':
        return { ok: false, detail: 'Trang đang ghi nhiều cuộc chat khác nhau' };
      case 'preview':
        return { ok: false, detail: 'Cuộc chat mới, Teams chưa tạo mã' };
      case 'unknown':
        return { ok: false, detail: 'Không tìm thấy' };
    }
  }

  function diagnostics(): DiagnosticItem[] {
    const box = composer();
    const button = box?.footer.querySelector<HTMLButtonElement>(SEL.sendButton);
    const api = box !== null && bridge.probe(box.editor);
    const messages = rendered(SEL.messageContent).filter(
      (content) => !content.parentElement?.closest(SEL.messageContent),
    );
    const inBubble = messages.filter((content) => content.closest(SEL.messageBubble)).length;
    return [
      { name: 'Ô soạn tin', ok: box !== null, detail: box ? 'Đã tìm thấy' : 'Không tìm thấy' },
      {
        name: 'Nút gửi',
        ok: Boolean(button),
        detail: button ? (button.disabled ? 'Đã tìm thấy, đang tắt' : 'Đã tìm thấy') : 'Không tìm thấy',
      },
      { name: 'Mã cuộc chat', ...describeChat() },
      { name: 'Trình soạn thảo', ok: api, detail: api ? 'Ghi được vào ô soạn tin' : 'Không kết nối được' },
      {
        name: 'Danh sách tin',
        ok: messages.length > 0,
        detail: messages.length > 0 ? `${messages.length} tin trên màn hình` : 'Không thấy tin nào (bình thường nếu cuộc chat này chưa có tin)',
      },
      {
        name: 'Khung tin',
        ok: inBubble > 0 && inBubble === messages.length,
        detail: `Tìm thấy khung của ${inBubble}/${messages.length} tin`,
      },
    ];
  }

  return {
    composer,
    conversation: () => statusFrom(idSources()),
    boxChatId,
    composerText,
    writtenText,
    holdsCode,
    hasAttachments: (handle) => handle.footer.querySelector(SEL.attachment) !== null || hasForeignImage(handle),
    clearComposer,
    diagnostics,
  };
}

function validIds(candidates: readonly (string | null | undefined)[]): string[] {
  const valid = candidates.filter(
    (id): id is string =>
      typeof id === 'string' && (id === SELF_CHAT_ID || id.startsWith(PREVIEW_CHAT_PREFIX) || THREAD_ID.test(id)),
  );
  return [...new Set(valid)];
}

export function typeOf(id: string): ConversationType {
  if (id.startsWith(PERSONAL_DIRECT_PREFIX)) return 'direct';
  return id === SELF_CHAT_ID ? 'self' : (TYPE_BY_DOMAIN[id.slice(id.indexOf('@') + 1)] ?? 'group');
}

function collapse(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** "(3) Chat | Ann Lee | Microsoft Teams" -> "Ann Lee"; "" when the title names no chat. */
function titleFromDocument(documentTitle: string): string {
  const parts = collapse(documentTitle.replace(/^\s*\(\d+\+?\)\s*/, '')).split(' | ');
  if (parts.length < 3 || !parts.at(-1)?.startsWith('Microsoft Teams')) return '';
  // A name may contain the separator itself.
  return parts.slice(1, -1).join(' | ');
}
