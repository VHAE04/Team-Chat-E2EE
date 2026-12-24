import { describeError, errorCodeOf } from '../../shared/errors';
import { formatFingerprint } from '../../shared/fingerprint';
import type { RpcResult } from '../../shared/rpc';
import type { ConversationRef } from '../../shared/types';
import type { Backend, ConversationStatus, SettingsView } from '../contracts';
import { h } from '../ui/dom';

export type InspectedKey = RpcResult<'publicKey.inspect'>['keys'][number];

export interface KeyCardDeps {
  backend: Backend;
  settings: SettingsView;
  conversation: () => ConversationStatus;
  /** False for events made by a script: the page must not be able to accept a key for the user. */
  isUserEvent: (event: Event) => boolean;
  /** The message with the key was sent by the user. */
  sentByUser: boolean;
  /** Called right before the card may change its height. */
  beforeResize: () => void;
}

export interface KeyCard {
  readonly element: HTMLElement;
  /** Follows the open chat and the saved keys; cheap when neither changed. */
  update(chat: ConversationStatus): void;
}

type CardState =
  | { kind: 'mine' }
  /** Sent by the user, but not their key as far as this browser knows: never the other person's key. */
  | { kind: 'sent' }
  /** What to do is not known yet, so nothing may be saved. */
  | { kind: 'wait'; reason: string }
  | { kind: 'in-use'; id: string; enabled: boolean }
  | { kind: 'offer'; conversation: ConversationRef; direct: boolean; shared: boolean; saved: string[] };

const TEXT = {
  hint: 'Đây là dấu vân tay của khoá. Hãy so với người kia qua điện thoại hoặc khi gặp trực tiếp.',
  mine: 'Đây là public key của bạn.',
  sent: 'Khoá này do bạn gửi đi, không phải khoá của người kia.',
  shared: 'Khoá này trùng với khoá của bạn: chỉ người có cùng private key mới đọc được.',
  inUse: 'Đang dùng khoá này cho cuộc chat này.',
  saved: 'Đã lưu khoá. Bật mã hoá ở thanh phía trên ô soạn tin.',
  differs:
    'Khoá này khác với khoá đang lưu cho cuộc chat này. Nếu đây là khoá cũ mà họ đã thay thì bỏ qua. Nếu là khoá mới thì có thể có người đang giả làm người kia: chỉ thay khi bạn đã so dấu vân tay ở trên với chính họ.',
  confirm: 'Bấm "Thay khoá đang lưu" để xác nhận.',
  useDirect: 'Dùng khoá này cho cuộc chat này',
  useGroup: 'Thêm khoá này',
  replace: 'Thay khoá đang lưu',
  noChat: 'Chưa xác định được cuộc chat đang mở nên khoá chưa được lưu. Hãy thử lại sau giây lát.',
  noSettings: 'Chưa đọc xong các khoá đã lưu nên khoá chưa được lưu. Hãy thử lại sau giây lát.',
  changed: 'Cuộc chat hoặc khoá đang lưu vừa thay đổi. Hãy xem lại rồi bấm lần nữa.',
} as const;

export function createKeyCard(key: InspectedKey, wire: string, deps: KeyCardDeps): KeyCard {
  const { backend, settings } = deps;
  let state: CardState = readState();
  let signature = JSON.stringify(state);
  /** The first of the two clicks that replace a saved key has been made. */
  let armed = false;
  let saving = false;
  let failure = '';
  /** Chat this card saved the key for; `seen` once the settings show it. */
  let saved: { id: string; seen: boolean } | null = null;

  const button = h('button', { class: 'use', ref: 'use-key', type: 'button', on: { click: onClick } });
  const status = h('div', { class: 'status', ref: 'key-status', attrs: { role: 'status' } });
  const element = h(
    'div',
    { class: 'key', ref: 'key-card' },
    h('div', { class: 'label', ref: 'label', text: '🔑 Public key' }),
    h('div', { class: 'fingerprint mono', ref: 'key-fingerprint', text: formatFingerprint(key.fingerprint) }),
    h('div', { class: 'hint', text: TEXT.hint }),
    status,
    button,
  );
  render();

  function readState(chat = deps.conversation()): CardState {
    const own = key.mine || settings.identity?.fingerprint === key.fingerprint;
    if (deps.sentByUser) return { kind: own ? 'mine' : 'sent' };
    if (!settings.loaded) return { kind: 'wait', reason: TEXT.noSettings };
    if (chat.kind !== 'ready') return { kind: 'wait', reason: TEXT.noChat };
    const stored = settings.conversation(chat.id);
    const fingerprints = (stored?.recipients ?? []).map((recipient) => recipient.fingerprint);
    if (fingerprints.includes(key.fingerprint)) {
      return { kind: 'in-use', id: chat.id, enabled: stored?.enabled === true };
    }
    return {
      kind: 'offer',
      conversation: { id: chat.id, title: chat.title },
      direct: chat.type === 'direct',
      // Two people can have the same pair; then each gets "their own" key from the other.
      shared: own,
      saved: fingerprints,
    };
  }

  /** True when what the card says had to change. */
  function refresh(chat?: ConversationStatus): boolean {
    const next = readState(chat);
    const nextSignature = JSON.stringify(next);
    if (nextSignature === signature) return false;
    state = next;
    signature = nextSignature;
    armed = false;
    failure = '';
    if (saved && next.kind === 'in-use' && next.id === saved.id) saved.seen = true;
    else if (saved?.seen) saved = null;
    render();
    return true;
  }

  function replacesKey(offer: CardState & { kind: 'offer' }): boolean {
    return offer.direct && offer.saved.length > 0;
  }

  function render(): void {
    const lines: HTMLElement[] = [];
    let label = '';
    if (state.kind === 'mine' || state.kind === 'sent') {
      lines.push(h('div', { text: TEXT[state.kind] }));
    } else if (state.kind === 'in-use') {
      const fresh = saved?.id === state.id && !state.enabled;
      lines.push(h('div', { text: fresh ? TEXT.saved : TEXT.inUse }));
    } else if (state.kind === 'wait') {
      label = TEXT.useDirect;
    } else if (saved?.id === state.conversation.id) {
      // Saved, but the settings here could not be read again yet.
      lines.push(h('div', { text: TEXT.saved }));
    } else {
      label = state.direct ? TEXT.useDirect : TEXT.useGroup;
      if (state.shared) lines.push(h('div', { text: TEXT.shared }));
      if (replacesKey(state)) {
        lines.push(h('div', { class: 'warning', text: TEXT.differs }));
        if (armed) {
          label = TEXT.replace;
          lines.push(h('div', { text: TEXT.confirm }));
        }
      }
    }
    if (failure) lines.push(h('div', { class: 'failure', text: failure }));
    deps.beforeResize();
    status.replaceChildren(...lines);
    button.hidden = label === '';
    button.textContent = label;
    button.disabled = saving;
  }

  function onClick(event: MouseEvent): void {
    if (!deps.isUserEvent(event) || saving) return;
    // The user agreed to what was on screen, not to what is true since a moment ago.
    if (refresh()) {
      failure = TEXT.changed;
      render();
      return;
    }
    if (state.kind === 'wait') {
      failure = state.reason;
      render();
      return;
    }
    if (state.kind !== 'offer') return;
    if (replacesKey(state)) {
      // The second half of a double click is not a second decision.
      if (armed && event.detail > 1) return;
      if (!armed) {
        armed = true;
        failure = '';
        render();
        return;
      }
    }
    void save(state.conversation, state.direct ? 'replace' : 'add');
  }

  async function save(conversation: ConversationRef, mode: 'add' | 'replace'): Promise<void> {
    saving = true;
    failure = '';
    render();
    let problem = '';
    try {
      await backend.call('conversation.saveKeys', { conversation, text: wire, mode });
      saved = { id: conversation.id, seen: false };
      // The background announces the change as well; a failure here only delays the update.
      await settings.refresh().catch(() => undefined);
    } catch (error) {
      problem = describeError(errorCodeOf(error));
    }
    saving = false;
    armed = false;
    refresh();
    // The settings may have shown the key before the background's answer came.
    if (saved && state.kind === 'in-use') saved.seen = true;
    failure = problem;
    render();
  }

  return { element, update: (chat) => void refresh(chat) };
}
