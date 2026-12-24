import { describeError, type ErrorCode } from '../../shared/errors';
import { h } from '../ui/dom';
import { linkify } from './linkify';

export function pendingView(): HTMLElement {
  return h('div', { class: 'pending' }, h('div', { class: 'label', ref: 'label', text: '🔒 Đang đọc tin…' }));
}

export function textView(text: string): HTMLElement {
  return h(
    'div',
    { class: 'ok' },
    h('div', { class: 'label', ref: 'label', text: '🔒 Đã mã hoá' }),
    h('div', { class: 'text', ref: 'message-text', attrs: { dir: 'auto' } }, ...linkify(text)),
  );
}

/** `beforeResize` is called right before the encrypted text opens or closes. */
export function failureView(label: string, code: ErrorCode, wire: string, beforeResize: () => void): HTMLElement {
  const cipher = h('div', { class: 'cipher mono', ref: 'cipher-text', text: wire, attrs: { hidden: true } });
  const toggle = h('button', {
    class: 'link',
    ref: 'show-cipher',
    type: 'button',
    text: 'Xem phần mã',
    attrs: { 'aria-expanded': 'false' },
    on: {
      click: () => {
        beforeResize();
        cipher.hidden = !cipher.hidden;
        toggle.textContent = cipher.hidden ? 'Xem phần mã' : 'Ẩn phần mã';
        toggle.setAttribute('aria-expanded', String(!cipher.hidden));
      },
    },
  });
  return h(
    'div',
    { class: 'error' },
    h('div', { class: 'label', ref: 'label', text: label }),
    h('div', { ref: 'message-error', text: describeError(code) }),
    toggle,
    cipher,
  );
}
