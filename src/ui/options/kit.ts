/** What the options page and the popup share: loading, running one action at a time, and small widgets. */
import { h } from '../../content/ui/dom';
import { STATE_CHANGED, type RpcMethod, type RpcParams, type RpcResult } from '../../shared/rpc';
import { errorText } from '../errors';

export type Call = <M extends RpcMethod>(method: M, params: RpcParams<M>) => Promise<RpcResult<M>>;

export interface PageDeps {
  call: Call;
  /** Calls back whenever the background says that stored data changed; returns the unsubscribe function. */
  onStateChanged(listener: () => void): () => void;
}

export function listenForStateChanges(listener: () => void): () => void {
  const onMessage = (message: unknown): void => {
    if (typeof message === 'object' && message !== null && 'type' in message && message.type === STATE_CHANGED) listener();
  };
  chrome.runtime.onMessage.addListener(onMessage);
  return () => chrome.runtime.onMessage.removeListener(onMessage);
}

export interface PageOptions<S> {
  status: HTMLElement;
  fetch(): Promise<S>;
  render(): void;
}

/** Holds the loaded data, allows one action at a time, and remembers which button waits for a second click. */
export class PageController<S> {
  /** Null until the data is loaded, and again when loading fails: no action may run on unknown data. */
  state: S | null = null;
  loadError: string | null = null;
  busy = false;
  armed: string | null = null;
  private latest: Promise<void> = Promise.resolve();
  private lostFocus: { ref: string; key: string } | null = null;

  constructor(private readonly options: PageOptions<S>) {
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') this.disarm();
      // A held Enter key clicks a button again and again, which would also confirm the second step.
      if (event.repeat && event.key === 'Enter' && event.target instanceof HTMLButtonElement) event.preventDefault();
    });
  }

  /** Resolves when the newest load has ended, also when that one was started later than this one. */
  load(): Promise<void> {
    const mine: Promise<void> = this.options.fetch().then(
      (state) => (this.latest === mine ? this.settle(state, null) : this.latest),
      (error: unknown) => (this.latest === mine ? this.settle(null, errorText(error)) : this.latest),
    );
    this.latest = mine;
    return mine;
  }

  /** Runs `action`, which returns the text to report, then reads the data again. Ignored while another one runs. */
  async run(progress: string, action: () => Promise<string>): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.armed = null;
    this.report(progress);
    this.render();
    try {
      const done = await action();
      await this.load();
      this.report(done);
    } catch (error) {
      this.report(errorText(error), 'error');
    } finally {
      this.busy = false;
      this.render();
    }
  }

  /** True on the second click on the same button. The first one shows the explanation instead. */
  confirm(id: string, event: MouseEvent): boolean {
    if (this.busy) return false;
    // The second half of a double click is not a decision.
    if (this.armed === id) return event.detail <= 1;
    this.armed = id;
    this.report('');
    this.render();
    return false;
  }

  disarm(): void {
    if (this.armed === null) return;
    this.armed = null;
    this.render();
  }

  report(text: string, kind: 'info' | 'error' = 'info'): void {
    this.options.status.textContent = text;
    this.options.status.dataset.kind = kind;
  }

  /** Lists are built again and buttons get disabled, both of which drop the keyboard focus. */
  render(): void {
    const before = document.activeElement;
    if (before instanceof HTMLElement && before.dataset.ref) {
      this.lostFocus = { ref: before.dataset.ref, key: before.dataset.key ?? '' };
    }
    this.options.render();
    const wanted = this.lostFocus;
    if (!wanted) return;
    if (document.activeElement === document.body) {
      [...document.querySelectorAll<HTMLElement>('[data-ref]')]
        .find((element) => element.dataset.ref === wanted.ref && (element.dataset.key ?? '') === wanted.key)
        ?.focus();
    }
    const now = document.activeElement;
    if (now && now !== document.body && !now.matches(':disabled')) this.lostFocus = null;
  }

  private settle(state: S | null, error: string | null): void {
    this.state = state;
    this.loadError = error;
    this.render();
  }
}

export interface SwitchOptions {
  id: string;
  title: string;
  enabled: boolean;
  disabled: boolean;
  onToggle(): void;
}

export function conversationSwitch({ id, title, enabled, disabled, onToggle }: SwitchOptions): HTMLButtonElement {
  return h(
    'button',
    {
      class: 'switch',
      ref: 'conversation-toggle',
      type: 'button',
      attrs: {
        role: 'switch',
        'aria-checked': String(enabled),
        'aria-label': `Mã hoá cuộc chat ${title}`,
        'data-key': id,
        disabled,
      },
      on: { click: onToggle },
    },
    h('span', { class: 'track', attrs: { 'aria-hidden': 'true' } }),
    h('span', { text: enabled ? 'Bật' : 'Tắt' }),
  );
}

export function conversationTitle(title: string): string {
  return title.trim() || 'Cuộc chat không tên';
}

export function toggledText(enabled: boolean): string {
  return enabled ? 'Đã bật mã hoá cho cuộc chat.' : 'Đã tắt mã hoá cho cuộc chat.';
}
