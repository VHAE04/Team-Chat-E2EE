import { AppError, describeError, errorCodeOf } from '../../shared/errors';
import { startsWithMarker } from '../../shared/wire';
import type {
  Backend,
  ChatBar,
  ComposerHandle,
  ConversationStatus,
  InputShield,
  SettingsView,
  ShowToast,
  TeamsPage,
  WireSender,
} from '../contracts';
import { createHost } from '../ui/dom';
import { BASE_CSS, syncTheme } from '../ui/theme';
import { createBarView, type BarModel, type BarState } from './bar-view';
import { createCover } from './cover';
import { followHeight } from './follow-height';
import { createKeyPanel } from './key-panel';
import { createSecureInput } from './secure-input';
import { BAR_CSS } from './styles';

export interface ChatBarDeps {
  backend: Backend;
  settings: SettingsView;
  page: TeamsPage;
  sender: WireSender;
  shield: InputShield;
  toast: ShowToast;
  doc: Document;
  /** True once reading the settings has been given up, so that nothing is encrypted. */
  settingsFailed?: () => boolean;
}

export interface ChatBarOptions {
  /** For tests only, where no event is ever trusted. */
  isTrusted?: (event: Event) => boolean;
}

type ReadyStatus = Extract<ConversationStatus, { kind: 'ready' }>;

const UNKNOWN_DELAY_MS = 3000;
/** A send that takes longer than this is shown; a normal one is over before the text could be read. */
const SLOW_SEND_MS = 1000;
/** Teams may put a saved draft back into its box after it was emptied; this ends such a contest. */
const MAX_TAKEOVERS = 5;
/** After a pause of this length it is no contest but something new, such as another "Reply". */
const CONTEST_MS = 1000;

export function createChatBar(deps: ChatBarDeps, options: ChatBarOptions = {}): ChatBar {
  const { backend, settings, page, sender, shield, toast, doc } = deps;
  const isTrusted = options.isTrusted ?? ((event: Event) => event.isTrusted);

  let composer: ComposerHandle | null = null;
  let status: ConversationStatus = { kind: 'unknown' };
  let destroyed = false;
  /** Our own use of Teams' box. Only one at a time, whichever chat it is for. */
  let running: { id: string; what: 'message' | 'key' } | null = null;
  /** Messages the user has sent off and Teams has not taken yet, oldest first. */
  let outbox: { id: string; text: string }[] = [];
  let sendIsSlow = false;
  let toggling = false;
  /** The chat whose encryption the user has just turned on: its input gets the focus. */
  let focusFor: string | null = null;
  /** The chat that is covered and ready to write in, with the attempts to empty Teams' box. */
  let active: { id: string; footer: HTMLElement; takeovers: number; lastTakeover: number } | null = null;
  let unknownTimer: ReturnType<typeof setTimeout> | null = null;
  let unknownForLong = false;

  const cover = createCover();
  const { host, root } = createHost('tce-bar', BASE_CSS + BAR_CSS);
  const secure = createSecureInput((event) => {
    if (isTrusted(event)) send();
  });
  const panel = createKeyPanel({ backend, settings, page, toast, isTrusted, onChange: update });
  const view = createBarView(
    {
      toggle: (event) => void toggle(event),
      openOptions: () => panel.openOptions(),
      openKeys: () => panel.setOpen(!panel.isOpen()),
      shareKey: (event) => void shareKey(event),
    },
    [panel.element, secure.element],
  );
  root.appendChild(view.element);

  const unprotect = shield.protect(host, {
    keydown: onKeydown,
    input() {
      if (root.activeElement === secure.textarea) secure.edited();
      else if (root.activeElement === panel.input) panel.edited();
    },
  });
  const unsubscribe = settings.subscribe(update);
  const stopFollowing = followHeight(host, doc);
  // Our input is empty by now, so nothing else tells the user that a message would be lost.
  const onLeave = (event: Event): void => {
    if (outbox.length > 0) event.preventDefault();
  };
  doc.defaultView?.addEventListener('beforeunload', onLeave);

  function onKeydown(event: KeyboardEvent): void {
    // Enter and Escape that belong to the input method, which Vietnamese typing uses.
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === 'Escape' && panel.isOpen()) {
      event.preventDefault();
      panel.setOpen(false);
      view.openKeysButton.focus();
      return;
    }
    if (event.key !== 'Enter' || event.shiftKey || root.activeElement !== secure.textarea) return;
    event.preventDefault();
    if (isTrusted(event)) send();
  }

  function stateOf(): BarState {
    if (!settings.loaded) return 'loading';
    if (status.kind !== 'ready') return status.kind;
    if (!settings.identity) return 'no-identity';
    const saved = settings.conversation(status.id);
    if (status.type !== 'self' && !saved?.recipients.length) return 'no-recipient';
    return saved?.enabled ? 'on' : 'off';
  }

  const isOnFor = (id: string): boolean => stateOf() === 'on' && status.kind === 'ready' && status.id === id;

  function update(): void {
    if (destroyed) return;
    const state = stateOf();
    watchUnknown(composer !== null && state === 'unknown');
    const parent = composer?.footer.parentElement;
    if (!composer || !parent) {
      active = null;
      cover.apply(null);
      renderInput(null, false);
      panel.render(null, false);
      host.remove();
      return;
    }
    const { footer } = composer;
    // Looked at before covering, which takes the focus out of Teams' box.
    const focusIsFree = hasFreeFocus(footer);
    const ready = state === 'on' && status.kind === 'ready' ? status : null;
    const opensChat = ready !== null && active?.id !== ready.id;
    const opens = opensChat || (ready !== null && active?.footer !== footer);
    if (!ready) active = null;
    else if (opens) active = { id: ready.id, footer, takeovers: 0, lastTakeover: 0 };

    const covered = ready !== null || (state === 'switching' && mayBeProtected());
    // Anywhere before the footer is good enough: insisting on the exact place could start an
    // endless contest with whatever else the page puts there.
    const inPlace =
      host.parentNode === parent && (host.compareDocumentPosition(footer) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    if (!inPlace) parent.insertBefore(host, footer);
    syncTheme(host, parent);

    renderInput(ready, covered);
    const tookOver = ready !== null && takeOverText(composer, ready.id);
    cover.apply(covered ? footer : null);
    const chat = state === 'no-recipient' || state === 'off' || state === 'on' ? status : null;
    panel.render(chat?.kind === 'ready' ? chat : null, isCheckOnly(state));
    view.render(modelOf(state));

    if (status.kind === 'ready' && status.id !== focusFor) focusFor = null;
    if (!ready) return;
    const wanted = focusFor === ready.id;
    if (wanted) focusFor = null;
    // When a chat opens, or after "Reply", Teams gives the focus to its own box, which cannot take
    // it while it is covered. Without this the user would type into nothing.
    const expected = (opensChat || tookOver) && !isTypingElsewhere(footer);
    if (wanted || expected || ((opens || !inPlace) && focusIsFree)) secure.textarea.focus();
  }

  /** States without a chat to keep keys for, in which the panel still offers the check of the page. */
  const isCheckOnly = (state: BarState): boolean => state === 'unknown' || state === 'no-identity';

  function renderInput(ready: ReadyStatus | null, shown: boolean): void {
    secure.render({
      id: ready?.id ?? null,
      title: ready?.title ?? '',
      shown,
      readOnly: ready === null,
      sendDisabled: ready === null || running?.what === 'key',
      sending: sendIsSlow && outbox.some((message) => message.id === ready?.id),
    });
  }

  function modelOf(state: BarState): BarModel {
    const model: BarModel = {
      state,
      visible: state !== 'unknown' || unknownForLong,
      before: '',
      title: '',
      after: '',
      hint: '',
      checked: null,
      toggleDisabled: toggling || running !== null,
      setup: state === 'no-identity',
      keysLabel: null,
      keysOpen: panel.isOpen(),
      share: false,
      shareDisabled: running !== null,
    };
    if (isCheckOnly(state)) model.keysLabel = 'Kiểm tra';
    if (state === 'loading') {
      model.before = deps.settingsFailed?.()
        ? 'Không đọc được cài đặt nên CHƯA mã hoá. Hãy tải lại trang Teams (F5).'
        : 'Đang tải cài đặt mã hoá…';
    }
    if (state === 'switching') model.before = 'Đang chuyển cuộc chat…';
    if (state === 'no-identity') model.before = 'Bạn chưa có khoá để mã hoá.';
    if (state === 'unknown') {
      model.before = 'Không nhận ra cuộc chat này nên chưa bật được mã hoá. Hãy tải lại trang (F5).';
    }
    if (state === 'preview') {
      model.before = 'Cuộc chat mới: hãy gửi tin đầu tiên như bình thường, rồi bật mã hoá ở đây.';
    }
    if (status.kind !== 'ready') return model;
    if (state === 'no-recipient') {
      model.before = 'Chưa có public key của ';
      model.title = status.title;
      model.after = '.';
      model.keysLabel = 'Nhập khoá';
      model.share = true;
    }
    if (state === 'off' || state === 'on') {
      model.checked = state === 'on';
      model.keysLabel = 'Khoá';
      model.share = status.type !== 'self';
      model.before = 'Không mã hoá';
    }
    if (state === 'on') {
      model.before = '🔒 Đang mã hoá với ';
      model.title = status.title;
      if (status.type === 'group' || status.type === 'channel') {
        model.after = ` · ${settings.conversation(status.id)?.recipients.length ?? 0} khoá`;
        model.hint = 'Thành viên chưa có khoá lưu ở đây sẽ không đọc được các tin này.';
      }
    }
    return model;
  }

  /** While the page names several chats, one of them being protected is enough to cover the box. */
  function mayBeProtected(): boolean {
    return status.kind === 'switching' && status.ids.some((id) => settings.conversation(id)?.enabled === true);
  }

  /** True when taking the focus takes it from nobody: it is nowhere, or in the box we replace. */
  function hasFreeFocus(footer: HTMLElement): boolean {
    const focused = doc.activeElement;
    if (focused && footer.contains(focused)) return true;
    const nowhere = !focused || focused === doc.body || focused === doc.documentElement;
    // Text the user has selected in a message, to copy it, would lose its selection.
    return nowhere && doc.getSelection()?.isCollapsed !== false;
  }

  function isTypingElsewhere(footer: HTMLElement): boolean {
    if (root.activeElement === panel.input) return true;
    const focused = doc.activeElement;
    return focused?.matches('input, textarea, select, [contenteditable="true"]') === true && !footer.contains(focused);
  }

  /**
   * Moves what Teams' box holds to our input: left there, Teams would keep it as a draft. Only when
   * the box names this chat, or the user has just turned encryption on here: right after a change of
   * chats it may still hold what was written to somebody else. True when there was something.
   */
  function takeOverText(from: ComposerHandle, id: string): boolean {
    if (running || !active) return false;
    if (!page.composerText(from).trim()) return false;
    if (page.boxChatId(from.footer) !== id && focusFor !== id) return false;
    const now = Date.now();
    if (now - active.lastTakeover > CONTEST_MS) active.takeovers = 0;
    if (active.takeovers >= MAX_TAKEOVERS) return false;
    active.takeovers++;
    active.lastTakeover = now;
    const written = page.writtenText(from);
    if (written.trim()) secure.addToDraft(id, written);
    page.clearComposer(from);
    return true;
  }

  function watchUnknown(unknown: boolean): void {
    if (!unknown) {
      if (unknownTimer !== null) clearTimeout(unknownTimer);
      unknownTimer = null;
      unknownForLong = false;
    } else if (unknownTimer === null && !unknownForLong) {
      unknownTimer = setTimeout(() => {
        unknownTimer = null;
        unknownForLong = true;
        update();
      }, UNKNOWN_DELAY_MS);
    }
  }

  async function toggle(event: Event): Promise<void> {
    const state = stateOf();
    if (!isTrusted(event) || toggling || running || status.kind !== 'ready') return;
    if (state !== 'on' && state !== 'off') return;
    const { id, title } = status;
    const enabled = state === 'off';
    toggling = true;
    update();
    try {
      await backend.call('conversation.setEnabled', { conversation: { id, title }, enabled });
      if (enabled) focusFor = id;
      // The background announces the change too; this only makes it show sooner.
      await settings.refresh().catch(() => undefined);
    } catch (cause) {
      toast(describeError(errorCodeOf(cause)), 'error');
    } finally {
      toggling = false;
      update();
    }
  }

  /** Hands the text to the outbox, so that the user can go on with the next message at once. */
  function send(): void {
    if (destroyed || running?.what === 'key' || status.kind !== 'ready' || !isOnFor(status.id)) return;
    const { id } = status;
    const text = secure.text();
    if (!text.trim()) return;
    secure.clearDraft(id);
    secure.setError(id, null);
    // After a click on the button the next message is typed here too.
    secure.textarea.focus();
    outbox.push({ id, text });
    if (!running) void sendOutbox();
  }

  async function sendOutbox(): Promise<void> {
    const slow = setTimeout(() => {
      sendIsSlow = true;
      update();
    }, SLOW_SEND_MS);
    for (let next = outbox[0]; next && !destroyed; next = outbox[0]) await deliver(next.id, next.text);
    clearTimeout(slow);
    sendIsSlow = false;
    update();
  }

  /** Sends the first message of the outbox and takes it out, or gives it back to the user. */
  async function deliver(id: string, text: string): Promise<void> {
    let sent = false;
    running = { id, what: 'message' };
    update();
    try {
      const { wire } = await backend.call('message.encrypt', { conversationId: id, text });
      if (destroyed) return;
      // The background answers for the chat; that the answer is a message of ours is checked here,
      // because everything handed to the sender ends up readable in Teams.
      if (!startsWithMarker(wire)) throw new AppError('INTERNAL');
      await sender.send(id, wire);
      sent = true;
      outbox.shift();
    } catch (cause) {
      const code = errorCodeOf(cause);
      // Those behind it for the same chat go back too: sent without it they would make no sense.
      const back = outbox.filter((message) => message.id === id).map((message) => message.text);
      outbox = outbox.filter((message) => message.id !== id);
      secure.putBack(id, back.join('\n'));
      secure.setError(id, code);
      // Asked of the page itself, because `status` may be one update behind.
      const open = page.conversation();
      if (open.kind !== 'ready' || open.id !== id || !isOnFor(id)) toast(describeError(code), 'error');
    } finally {
      running = null;
      update();
    }
    if (destroyed || !composer || !isOnFor(id)) return;
    // The user may have gone on to something else by now. Text that came back needs them again,
    // but not while they are writing.
    const { footer } = composer;
    if (sent ? hasFreeFocus(footer) : !isTypingElsewhere(footer)) secure.textarea.focus();
  }

  async function shareKey(event: Event): Promise<void> {
    if (!isTrusted(event) || running || status.kind !== 'ready') return;
    const { id } = status;
    running = { id, what: 'key' };
    update();
    try {
      const { wire } = await backend.call('publicKey.share', {});
      if (destroyed) return;
      if (!startsWithMarker(wire)) throw new AppError('INTERNAL');
      await sender.send(id, wire);
      toast('Đã gửi public key của bạn.');
    } catch (cause) {
      toast(describeError(errorCodeOf(cause)), 'error');
    } finally {
      running = null;
      update();
    }
  }

  return {
    sync(nextComposer, nextStatus) {
      composer = nextComposer;
      status = nextStatus;
      update();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      watchUnknown(false);
      doc.defaultView?.removeEventListener('beforeunload', onLeave);
      stopFollowing();
      unsubscribe();
      unprotect();
      cover.apply(null);
      host.remove();
    },
  };
}
