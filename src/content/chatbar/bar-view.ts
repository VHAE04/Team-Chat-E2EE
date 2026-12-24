import { h } from '../ui/dom';
import { setAttr, setDisabled, setShown, setText } from './dom-state';

export type BarState =
  | 'loading'
  | 'no-identity'
  | 'no-recipient'
  | 'off'
  | 'on'
  | 'switching'
  | 'preview'
  | 'unknown';

export interface BarModel {
  state: BarState;
  /** False hides the whole bar, for the first moments of an unknown chat. */
  visible: boolean;
  /** The sentence around the chat's name; the name comes from other people and gets its own element. */
  before: string;
  title: string;
  after: string;
  hint: string;
  /** null: no switch in this state. */
  checked: boolean | null;
  toggleDisabled: boolean;
  setup: boolean;
  /** Label of the button that opens the key panel; null: no button. */
  keysLabel: string | null;
  keysOpen: boolean;
  share: boolean;
  shareDisabled: boolean;
}

export interface BarActions {
  toggle(event: Event): void;
  openOptions(): void;
  openKeys(): void;
  shareKey(event: Event): void;
}

export interface BarView {
  readonly element: HTMLElement;
  readonly openKeysButton: HTMLButtonElement;
  render(model: BarModel): void;
}

export const KEY_PANEL_ID = 'tce-key-panel';

/** The compact row, with `sections` (key panel, encrypted input) below it. */
export function createBarView(actions: BarActions, sections: readonly HTMLElement[]): BarView {
  const switchText = h('span', { attrs: { 'aria-hidden': 'true' } });
  const toggle = h(
    'button',
    {
      ref: 'toggle',
      class: 'switch',
      type: 'button',
      attrs: { role: 'switch', 'aria-checked': 'false', 'aria-label': 'Mã hoá tin trong cuộc chat này' },
      on: { click: (event) => actions.toggle(event) },
    },
    h('span', { class: 'track', attrs: { 'aria-hidden': 'true' } }),
    switchText,
  );
  const before = h('span');
  // bdi: a name with right-to-left control characters must not reorder our own words.
  const title = h('bdi');
  const after = h('span');
  const status = h(
    'div',
    { ref: 'status', class: 'status', attrs: { role: 'status', 'aria-live': 'polite' } },
    before,
    title,
    after,
  );
  const hint = h('p', { class: 'hint' });
  const setup = h('button', {
    ref: 'open-options',
    class: 'primary',
    type: 'button',
    text: 'Thiết lập khoá',
    on: { click: () => actions.openOptions() },
  });
  const openKeys = h('button', {
    ref: 'open-keys',
    type: 'button',
    attrs: { 'aria-expanded': 'false', 'aria-controls': KEY_PANEL_ID },
    on: { click: () => actions.openKeys() },
  });
  const share = h('button', {
    ref: 'share-key',
    type: 'button',
    text: 'Gửi public key của tôi',
    on: { click: (event) => actions.shareKey(event) },
  });
  const element = h(
    'section',
    { ref: 'bar', class: 'bar', attrs: { 'data-state': 'loading', 'aria-label': 'Mã hoá tin nhắn' } },
    h('div', { class: 'row' }, toggle, status, h('div', { class: 'actions' }, setup, openKeys, share), hint),
    ...sections,
  );

  return {
    element,
    openKeysButton: openKeys,
    render(model) {
      setAttr(element, 'data-state', model.state);
      setShown(element, model.visible);
      setShown(toggle, model.checked !== null);
      setAttr(toggle, 'aria-checked', String(model.checked === true));
      setText(switchText, model.checked ? 'Bật' : 'Tắt');
      setDisabled(toggle, model.toggleDisabled);
      setText(before, model.before);
      setText(title, model.title);
      setAttr(title, 'title', model.title || null);
      setText(after, model.after);
      setText(hint, model.hint);
      setShown(hint, model.hint !== '');
      setShown(setup, model.setup);
      setShown(openKeys, model.keysLabel !== null);
      setText(openKeys, model.keysLabel ?? '');
      setAttr(openKeys, 'aria-expanded', String(model.keysOpen));
      setShown(share, model.share);
      setDisabled(share, model.shareDisabled);
    },
  };
}
