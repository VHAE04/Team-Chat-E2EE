import { byRef, h } from '../../content/ui/dom';
import { shortFingerprint } from '../../shared/fingerprint';
import type { RpcResult } from '../../shared/rpc';
import type { ConversationSettings } from '../../shared/types';
import { errorText } from '../errors';
import { conversationSwitch, conversationTitle, PageController, toggledText, type PageDeps } from '../options/kit';

const MAX_CONVERSATIONS = 8;

/** Starts the popup in the current document. Resolves after the first load. */
export async function startPopup({ call, onStateChanged }: PageDeps): Promise<void> {
  const ref = (name: string): HTMLElement => byRef(document, name);
  const identityLine = ref('popup-identity');
  const openOptions = ref('popup-open-options');

  const page = new PageController<RpcResult<'state.get'>>({
    status: ref('status'),
    fetch: () => call('state.get', {}),
    render,
  });

  function render(): void {
    const { state, busy } = page;
    const identity = state?.identity ?? null;
    identityLine.replaceChildren(
      ...(identity
        ? ['Khoá của bạn: ', h('span', { class: 'mono', text: shortFingerprint(identity.fingerprint) })]
        : [state ? 'Bạn chưa có khoá.' : (page.loadError ?? 'Đang tải…')]),
    );
    const needsKey = state !== null && !identity;
    openOptions.textContent = needsKey ? 'Tạo hoặc nhập khoá' : 'Khoá và cài đặt';
    openOptions.classList.toggle('primary', needsKey);

    // The newest ones, listed by name: a row that jumps to the top after a click is easy to hit twice.
    const conversations = [...(state?.conversations ?? [])]
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, MAX_CONVERSATIONS)
      .sort((a, b) => a.title.localeCompare(b.title, 'vi'));
    ref('conversation-empty').hidden = !state || conversations.length > 0;
    ref('conversation-list').replaceChildren(...conversations.map((conversation) => row(conversation, busy)));
  }

  function row(conversation: ConversationSettings, busy: boolean): HTMLElement {
    const { id, enabled } = conversation;
    const title = conversationTitle(conversation.title);
    return h(
      'li',
      { class: 'row' },
      h('span', { class: 'title', text: title, title }),
      conversationSwitch({ id, title, enabled, disabled: busy, onToggle: () => toggle(conversation) }),
    );
  }

  function toggle({ id, title, enabled }: ConversationSettings): void {
    void page.run('', async () => {
      const saved = await call('conversation.setEnabled', { conversation: { id, title }, enabled: !enabled });
      return toggledText(saved.enabled);
    });
  }

  // Not a page.run: the settings must open even while the data cannot be read.
  openOptions.addEventListener('click', () => {
    call('options.open', {}).catch((error: unknown) => page.report(errorText(error), 'error'));
  });

  onStateChanged(() => void page.load());
  page.render();
  await page.load();
}
