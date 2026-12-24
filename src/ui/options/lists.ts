import { h } from '../../content/ui/dom';
import { SELF_CHAT_ID } from '../../shared/constants';
import { formatFingerprint } from '../../shared/fingerprint';
import type { ConversationSettings, IdentityInfo } from '../../shared/types';
import { conversationSwitch, conversationTitle } from './kit';

export function formatDate(time: number): string {
  return new Date(time).toLocaleDateString('vi-VN');
}

/** The explanation shown between the first and the second click of a step that cannot be undone. */
export function confirmNote(text: string, onCancel: () => void): HTMLElement {
  return h(
    'div',
    { class: 'confirm', attrs: { role: 'alert' } },
    h('p', { text }),
    h('button', { class: 'link', ref: 'cancel', type: 'button', text: 'Huỷ', on: { click: onCancel } }),
  );
}

/** Shown before a private key leaves the extension as a file. */
export const BACKUP_WARNING =
  'Ai có file này đều đọc được các tin đã mã hoá cho khoá này. Chỉ cất nó ở nơi riêng của bạn và đừng gửi cho bất kỳ ai.';

export interface ListContext {
  busy: boolean;
  armed: string | null;
  onCancel(): void;
}

export const oldKeyStep = (fingerprint: string): string => `delete-old:${fingerprint}`;
export const backupStep = (fingerprint: string): string => `backup-old:${fingerprint}`;
/** Names the key, so that a warning shown for one key never counts for the one that has taken its place. */
export const backupCurrentStep = (fingerprint: string): string => `download-private:${fingerprint}`;
export const conversationStep = (id: string): string => `delete-conversation:${id}`;

export function oldKeyRow(
  key: IdentityInfo,
  { busy, armed, onCancel }: ListContext,
  handlers: { onBackup(event: MouseEvent): void; onDelete(event: MouseEvent): void },
): HTMLElement {
  const confirming = armed === oldKeyStep(key.fingerprint);
  const backingUp = armed === backupStep(key.fingerprint);
  const shown = formatFingerprint(key.fingerprint);
  return h(
    'li',
    { class: 'row' },
    h(
      'div',
      { class: 'row-main' },
      h('span', { class: 'mono', text: shown }),
      h('span', { class: 'soft', text: `RSA ${key.bits} bit, tạo hoặc nhập ngày ${formatDate(key.createdAt)}` }),
    ),
    h('button', {
      ref: 'backup-old',
      class: backingUp ? 'danger' : '',
      type: 'button',
      text: backingUp ? 'Tôi hiểu, tải khoá cũ' : 'Sao lưu',
      attrs: { 'data-key': key.fingerprint, disabled: busy, 'aria-label': backingUp ? null : `Sao lưu khoá cũ ${shown}` },
      on: { click: handlers.onBackup },
    }),
    h('button', {
      ref: 'delete-old',
      class: confirming ? 'danger' : '',
      type: 'button',
      text: confirming ? 'Tôi hiểu, xoá hẳn' : 'Xoá',
      attrs: { 'data-key': key.fingerprint, disabled: busy, 'aria-label': confirming ? null : `Xoá khoá cũ ${shown}` },
      on: { click: handlers.onDelete },
    }),
    backingUp && confirmNote(BACKUP_WARNING, onCancel),
    confirming &&
      confirmNote('Nếu bạn chưa sao lưu khoá này thì mọi tin đã mã hoá cho nó sẽ vĩnh viễn không đọc được nữa.', onCancel),
  );
}

export function conversationRow(
  conversation: ConversationSettings,
  { busy, armed, onCancel }: ListContext,
  handlers: { onToggle(): void; onDelete(event: MouseEvent): void },
): HTMLElement {
  const confirming = armed === conversationStep(conversation.id);
  const title = conversationTitle(conversation.title);
  const noKeys =
    conversation.id === SELF_CHAT_ID ? 'Chat với chính mình, chỉ cần khoá của bạn.' : 'Chưa có khoá của người nhận.';
  return h(
    'li',
    { class: 'row' },
    h(
      'div',
      { class: 'row-main' },
      h('strong', { class: 'title', text: title }),
      ...(conversation.recipients.length > 0
        ? conversation.recipients.map((key) => h('span', { class: 'mono', text: formatFingerprint(key.fingerprint) }))
        : [h('span', { class: 'soft', text: noKeys })]),
    ),
    conversationSwitch({
      id: conversation.id,
      title,
      enabled: conversation.enabled,
      disabled: busy,
      onToggle: handlers.onToggle,
    }),
    h('button', {
      ref: 'conversation-delete',
      class: confirming ? 'danger' : '',
      type: 'button',
      text: confirming ? 'Tôi hiểu, xoá' : 'Xoá',
      attrs: { 'data-key': conversation.id, disabled: busy, 'aria-label': confirming ? null : `Xoá cuộc chat ${title}` },
      on: { click: handlers.onDelete },
    }),
    confirming &&
      confirmNote(
        'Khoá đã lưu của cuộc chat này sẽ bị xoá và mã hoá sẽ tắt: tin bạn gửi sau đó là tin thường.',
        onCancel,
      ),
  );
}
