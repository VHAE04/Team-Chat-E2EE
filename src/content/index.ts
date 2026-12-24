/**
 * Entry point of the content script: creates the parts and feeds them the page's changes.
 * It runs at document_start, so the guard and the shield listen before any script of the page does.
 */
import { describeError } from '../shared/errors';
import { callBackground, STATE_CHANGED } from '../shared/rpc';
import { createChatBar } from './chatbar';
import type { Backend, BlockedAction } from './contracts';
import { createInputShield } from './guard/input-shield';
import { createSendGuard } from './guard/send-guard';
import { createMessageReader } from './reader';
import { createSettingsView } from './settings';
import { createEditorBridge } from './teams/editor-bridge';
import { createTeamsPage } from './teams/page';
import { withSavedChats } from './teams/saved-chats';
import { SEL, THREAD_ID_ATTR } from './teams/selectors';
import { createWireSender } from './teams/sender';
import { createToast } from './toast';

const BLOCKED_TEXT: Record<BlockedAction, string> = {
  enter: 'Cuộc chat này đang bật mã hoá nên không gửi được từ ô của Teams. Hãy dùng ô có khung xanh.',
  click: 'Cuộc chat này đang bật mã hoá nên không gửi được từ ô của Teams. Hãy dùng ô có khung xanh.',
  schedule: 'Đang bật mã hoá nên không hẹn giờ gửi được.',
  edit: 'Đã chặn: sửa tin ở đây sẽ lưu thành chữ thường, trong khi cuộc chat đang bật mã hoá. Hãy tắt mã hoá nếu bạn vẫn muốn sửa.',
};

const backend: Backend = { call: callBackground };
const toast = createToast(document);

let settingsFailed = false;
const settings = createSettingsView(backend, {
  onError: () => {
    settingsFailed = true;
    toast('Extension mã hoá không đọc được cài đặt nên chưa hoạt động. Hãy tải lại trang Teams (F5).', 'error');
    schedule();
  },
});

const bridge = createEditorBridge(document);
const page = withSavedChats(createTeamsPage({ doc: document, win: window, bridge }), settings);

/** How long a box may be on screen without the page naming its chat before it counts as unprotected. */
const UNKNOWN_GRACE_MS = 3000;
let currentEditor: Element | undefined;
let unknownSince: number | null = null;

/** The extension was updated or removed: this script stays in the page, but no longer hears of changes. */
const isOutdated = (): boolean => !chrome.runtime?.id;

/** Decides without waiting, because it is asked while a key press is being handled. */
function isProtected(footer: Element | null): boolean {
  if (isOutdated()) return true;
  // Until the settings are in, the chat may be one the user wants encrypted. If they never arrive,
  // the user has been told, and blocking every message in Teams would not protect anything.
  if (!settings.loaded) return !settingsFailed;
  // There can be a second box on the page, for another chat than the one in the header.
  const boxChat = footer && page.boxChatId(footer);
  if (boxChat && settings.conversation(boxChat)?.enabled) return true;
  const status = page.conversation();
  switch (status.kind) {
    case 'ready':
      return settings.conversation(status.id)?.enabled === true;
    case 'switching':
      return status.ids.some((id) => settings.conversation(id)?.enabled === true);
    case 'preview':
      return false;
    case 'unknown':
      // The header of a protected chat may simply not be there yet. Blocking for good would make
      // Teams unusable if Microsoft renames what we look for, and the bar says so in that case.
      return unknownSince === null || Date.now() - unknownSince < UNKNOWN_GRACE_MS;
  }
}

const shield = createInputShield(window);
const guard = createSendGuard({
  win: window,
  isProtected,
  onBlocked: (action) => {
    toast(isOutdated() ? describeError('EXTENSION_RELOADED') : BLOCKED_TEXT[action], 'error');
    schedule();
  },
});
const sender = createWireSender({
  page,
  bridge,
  allow: (action) => guard.allow(action),
  useCodeBlock: () => settings.preferences.codeBlock,
  wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
});
const reader = createMessageReader({ backend, settings, conversation: () => page.conversation(), doc: document });
const chatBar = createChatBar({
  backend,
  settings,
  page,
  sender,
  shield,
  toast,
  doc: document,
  settingsFailed: () => settingsFailed,
});

/** Above this many changed parts, one look at the whole page is cheaper. */
const MAX_DIRTY = 200;
const dirty = new Set<Element>();
let scheduled = false;

function schedule(): void {
  if (scheduled) return;
  scheduled = true;
  setTimeout(update, 16);
}

function update(): void {
  scheduled = false;
  const parts = dirty.size > MAX_DIRTY ? [document] : [...dirty];
  dirty.clear();
  for (const part of parts) if (part.isConnected) reader.scan(part);

  const composer = page.composer();
  const status = page.conversation();
  if (status.kind !== 'unknown' || composer?.editor !== currentEditor) unknownSince = null;
  if (status.kind === 'unknown') unknownSince ??= Date.now();
  currentEditor = composer?.editor;
  chatBar.sync(composer, status);
  reader.update(status);
}

function collect(records: MutationRecord[]): void {
  for (const record of records) {
    if (record.type === 'attributes') continue;
    const target = record.target instanceof Element ? record.target : record.target.parentElement;
    // Inside a message any change counts, also the removal of what we added; elsewhere only new parts do.
    if (target?.closest(SEL.messageContent)) dirty.add(target);
    else for (const node of record.addedNodes) if (node instanceof Element) dirty.add(node);
  }
  schedule();
}

new MutationObserver(collect).observe(document, {
  subtree: true,
  childList: true,
  characterData: true,
  // Teams can switch to another chat by changing these on the elements that are already there.
  attributes: true,
  attributeFilter: ['id', 'value', THREAD_ID_ATTR],
});

settings.subscribe(schedule);
chrome.runtime.onMessage.addListener((message: unknown, from) => {
  if (from.id !== chrome.runtime.id) return;
  if ((message as { type?: unknown } | null)?.type === STATE_CHANGED) void settings.refresh();
});

if (document.body) dirty.add(document.body);
schedule();
