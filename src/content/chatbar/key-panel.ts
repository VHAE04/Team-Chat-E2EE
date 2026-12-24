import { describeError, errorCodeOf } from '../../shared/errors';
import { formatFingerprint, shortFingerprint } from '../../shared/fingerprint';
import type { ConversationRef, RecipientKey } from '../../shared/types';
import type { Backend, ConversationType, SettingsView, ShowToast, TeamsPage } from '../contracts';
import { h } from '../ui/dom';
import { KEY_PANEL_ID } from './bar-view';
import { setAttr, setDisabled, setShown, setText } from './dom-state';

const MAX_FILE_BYTES = 200 * 1024;
const FILE_NAME = /\.(?:pem|pub|txt|key)$/i;
const SAVE = 'Lưu khoá';
const REPLACE = 'Thay khoá đang lưu';

export interface PanelChat extends ConversationRef {
  type: ConversationType;
}

export interface KeyPanelDeps {
  backend: Backend;
  settings: SettingsView;
  page: TeamsPage;
  toast: ShowToast;
  /** False for events a script of the page made up. */
  isTrusted(event: Event): boolean;
  /** Opened or closed. */
  onChange(): void;
}

export interface KeyPanel {
  readonly element: HTMLElement;
  readonly input: HTMLTextAreaElement;
  isOpen(): boolean;
  setOpen(open: boolean): void;
  /**
   * null while no chat is certain: the panel is out of sight, and comes back only for the same chat.
   * With `checkOnly` it can still be opened, for the check of the page and nothing else.
   */
  render(chat: PanelChat | null, checkOnly: boolean): void;
  /** The user changed the text in the key box. */
  edited(): void;
  openOptions(): void;
}

export function createKeyPanel(deps: KeyPanelDeps): KeyPanel {
  const { backend, settings, page, toast } = deps;
  let open = false;
  let chat: PanelChat | null = null;
  let checkOnly = false;
  /** Opened for the check of the page alone; says nothing about the keys of a chat. */
  let checkOpen = false;
  /** The chat the typed key belongs to. */
  let boundId: string | null = null;
  /** What the user has been warned about: exactly this text replacing exactly these keys. */
  let confirmed: string | null = null;
  let busy = false;
  let listed: string | null = null;

  const title = h('label', { class: 'title', attrs: { for: 'tce-key-input' } });
  const input = h('textarea', {
    ref: 'key-input',
    class: 'mono',
    attrs: {
      id: 'tce-key-input',
      spellcheck: 'false',
      autocomplete: 'off',
      placeholder: '-----BEGIN PUBLIC KEY-----',
      'aria-describedby': 'tce-key-error',
    },
  });
  const file = h('input', {
    ref: 'key-file',
    type: 'file',
    attrs: { accept: '.pem,.pub,.txt,.key', 'aria-label': 'Chọn file public key' },
    on: { change: () => void readFile() },
  });
  const save = h('button', {
    ref: 'save-key',
    class: 'primary',
    type: 'button',
    text: SAVE,
    on: { click: (event) => void saveKey(event) },
  });
  const error = h('p', {
    ref: 'key-error',
    class: 'error',
    attrs: { id: 'tce-key-error', role: 'alert', 'aria-live': 'assertive' },
  });
  const list = h('ul', { ref: 'key-list', class: 'keys', attrs: { 'aria-label': 'Public key đã lưu' } });
  const own = h('span', { class: 'mono' });
  const ownLine = h('p', { class: 'hint' }, 'Dấu vân tay khoá của bạn: ', own);
  const ownKey = h('button', {
    class: 'link',
    type: 'button',
    text: 'Khoá của tôi',
    on: { click: () => openOptions() },
  });
  const result = h('ul', { ref: 'diagnose-result', class: 'report', attrs: { 'aria-live': 'polite' } });
  const copy = h('button', {
    class: 'quiet',
    type: 'button',
    text: 'Sao chép kết quả',
    on: { click: () => void copyReport() },
  });
  copy.hidden = true;

  const chatKeys = h(
    'div',
    {},
    title,
    input,
    h('div', { class: 'actions' }, h('label', { class: 'file' }, 'Chọn file…', file), save),
    error,
    list,
    h('p', {
      class: 'hint',
      text: 'Hãy so dấu vân tay của khoá với người kia qua điện thoại hoặc khi gặp trực tiếp.',
    }),
  );
  const element = h(
    'div',
    {
      ref: 'key-panel',
      class: 'panel',
      attrs: { id: KEY_PANEL_ID, role: 'region', 'aria-label': 'Khoá của cuộc chat' },
    },
    chatKeys,
    ownLine,
    h(
      'div',
      { class: 'actions' },
      ownKey,
      h('button', {
        ref: 'diagnose',
        class: 'quiet',
        type: 'button',
        text: 'Kiểm tra tương thích với Teams',
        on: { click: () => diagnose() },
      }),
      copy,
    ),
    result,
  );
  element.hidden = true;

  const isOpen = (): boolean => (chat ? open : checkOpen);

  const recipients = (): RecipientKey[] => (chat ? (settings.conversation(chat.id)?.recipients ?? []) : []);

  /** One string for "this text replaces these keys in this chat"; any change makes it another one. */
  const replacement = (text: string): string =>
    JSON.stringify([boundId, text, recipients().map((key) => key.fingerprint)]);

  const showError = (text: string): void => setText(error, text);

  function reset(): void {
    input.value = '';
    confirmed = null;
    showError('');
  }

  function openOptions(): void {
    backend.call('options.open', {}).catch((cause: unknown) => toast(describeError(errorCodeOf(cause)), 'error'));
  }

  async function saveKey(event: MouseEvent): Promise<void> {
    if (!deps.isTrusted(event) || busy || !chat) return;
    const target = chat;
    const text = input.value.trim();
    if (!text) return showError('Hãy dán public key của người kia vào ô trên.');
    if (/PRIVATE KEY/i.test(text)) {
      reset();
      return showError(describeError('PRIVATE_KEY_GIVEN'));
    }
    const replaces = target.type === 'direct' && recipients().length > 0;
    if (replaces) {
      if (confirmed !== replacement(text)) {
        confirmed = replacement(text);
        showError('Cuộc chat này đã có khoá. Chỉ thay khi người kia xác nhận họ đã đổi khoá.');
        renderSave();
        return;
      }
      // The second half of a double click is not a second decision.
      if (event.detail > 1) return;
    }
    busy = true;
    showError('');
    renderSave();
    try {
      await backend.call('conversation.saveKeys', {
        conversation: { id: target.id, title: target.title },
        text,
        mode: target.type === 'direct' ? 'replace' : 'add',
      });
      if (boundId === target.id) reset();
      toast('Đã lưu public key.');
      await reload();
    } catch (cause) {
      report(target.id, cause);
    } finally {
      busy = false;
      confirmed = null;
      renderAll();
    }
  }

  async function removeKey(event: Event, fingerprint: string): Promise<void> {
    if (!deps.isTrusted(event) || busy || !chat) return;
    const id = chat.id;
    const wasEnabled = settings.conversation(id)?.enabled === true;
    busy = true;
    showError('');
    renderAll();
    try {
      const saved = await backend.call('conversation.removeKey', { conversationId: id, fingerprint });
      toast(wasEnabled && !saved.enabled ? 'Đã xoá khoá cuối cùng nên mã hoá đã tắt trong cuộc chat này.' : 'Đã xoá khoá.');
      await reload();
    } catch (cause) {
      report(id, cause);
    } finally {
      busy = false;
      renderAll();
      if (open && boundId === id) input.focus();
    }
  }

  /** An error of another chat than the one on screen goes to a toast. */
  function report(id: string, cause: unknown): void {
    const text = describeError(errorCodeOf(cause));
    if (open && boundId === id) showError(text);
    else toast(text, 'error');
  }

  /** The background announces changes too; this only makes the result show sooner. */
  async function reload(): Promise<void> {
    await settings.refresh().catch(() => undefined);
  }

  async function readFile(): Promise<void> {
    const chosen = file.files?.[0];
    const id = boundId;
    if (!chosen) return;
    let problem = '';
    let text = '';
    if (!FILE_NAME.test(chosen.name)) problem = 'Chỉ nhận file .pem, .pub, .txt hoặc .key.';
    else if (chosen.size > MAX_FILE_BYTES) problem = 'File quá lớn. File khoá chỉ được tối đa 200 kB.';
    else {
      try {
        text = await chosen.text();
      } catch {
        problem = 'Không đọc được file này.';
      }
      if (/PRIVATE KEY/i.test(text)) problem = describeError('PRIVATE_KEY_GIVEN');
    }
    // Lets the same file be chosen again.
    file.value = '';
    if (boundId !== id) return;
    if (!problem) input.value = text.trim();
    edited();
    showError(problem);
  }

  function edited(): void {
    confirmed = null;
    showError('');
    renderSave();
  }

  /** An earlier result may be about another chat or an older state of the page. */
  function clearReport(): void {
    result.replaceChildren();
    copy.hidden = true;
  }

  function diagnose(): void {
    try {
      const items = page.diagnostics().map(({ name, ok, detail }) =>
        h('li', { text: `${ok ? '✓' : '✗'} ${name}${detail ? `: ${detail}` : ''}` }),
      );
      result.replaceChildren(...items);
      copy.hidden = items.length === 0;
    } catch {
      toast(describeError('INTERNAL'), 'error');
    }
  }

  async function copyReport(): Promise<void> {
    const lines = Array.from(result.children, (item) => item.textContent ?? '');
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      toast('Đã sao chép.');
    } catch {
      toast('Không sao chép được. Hãy chọn các dòng kết quả rồi sao chép bằng tay.', 'error');
    }
  }

  function renderSave(): void {
    if (confirmed !== null && confirmed !== replacement(input.value.trim())) {
      confirmed = null;
      showError('');
    }
    setText(save, confirmed === null ? SAVE : REPLACE);
    setDisabled(save, busy);
  }

  function renderList(): void {
    const mine = settings.identity?.fingerprint;
    const keys = recipients();
    const version = JSON.stringify([keys.map((key) => [key.fingerprint, key.bits]), mine]);
    if (version !== listed) {
      listed = version;
      list.replaceChildren(
        ...keys.map((key) =>
          h(
            'li',
            {},
            h('span', { class: 'mono', text: formatFingerprint(key.fingerprint) }),
            h('span', { text: `RSA ${key.bits}` }),
            h('button', {
              ref: 'remove-key',
              type: 'button',
              text: 'Xoá',
              attrs: { 'aria-label': `Xoá khoá ${shortFingerprint(key.fingerprint)}` },
              on: { click: (event) => void removeKey(event, key.fingerprint) },
            }),
            key.fingerprint === mine &&
              h('span', {
                class: 'warning',
                text: 'Đây cũng là public key của bạn: chỉ người có cùng private key mới đọc được.',
              }),
          ),
        ),
      );
    }
    for (const button of list.querySelectorAll('button')) setDisabled(button, busy);
    setText(own, mine ? formatFingerprint(mine) : '');
    setShown(ownLine, chat !== null && mine !== undefined);
  }

  function renderAll(): void {
    const group = chat !== null && chat.type !== 'direct' && chat.type !== 'self';
    setText(title, group ? 'Public key của các thành viên (dán được nhiều khoá)' : 'Public key của người kia');
    setAttr(input, 'rows', '4');
    renderList();
    renderSave();
    setShown(chatKeys, chat !== null);
    setShown(ownKey, chat !== null);
    setShown(element, isOpen());
  }

  return {
    element,
    input,
    isOpen,
    setOpen(next) {
      if (isOpen() === next) return;
      if (chat) open = next;
      else checkOpen = next && checkOnly;
      if (next) clearReport();
      else if (chat) reset();
      renderAll();
      deps.onChange();
      if (chat && open) input.focus();
    },
    render(next, onlyCheck) {
      chat = next;
      checkOnly = onlyCheck;
      if (!onlyCheck) checkOpen = false;
      if (next && next.id !== boundId) {
        // A key typed for one chat must never be saved for another.
        boundId = next.id;
        open = false;
        reset();
      }
      renderAll();
    },
    edited,
    openOptions,
  };
}

