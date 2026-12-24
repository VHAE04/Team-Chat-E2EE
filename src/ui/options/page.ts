import { byRef, h } from '../../content/ui/dom';
import { DEFAULT_RSA_BITS, RSA_SIZES, type RsaBits } from '../../shared/constants';
import { AppError } from '../../shared/errors';
import { formatFingerprint } from '../../shared/fingerprint';
import type { ConversationSettings, IdentityInfo, Preferences } from '../../shared/types';
import { HOLDS_PRIVATE_KEY, startDecryptPanel } from '../decrypt/panel';
import { PageError } from '../errors';
import { downloadText, readKeyFile } from './files';
import { PageController, toggledText, type PageDeps } from './kit';
import {
  BACKUP_WARNING,
  backupCurrentStep,
  backupStep,
  confirmNote,
  conversationRow,
  conversationStep,
  formatDate,
  oldKeyRow,
  oldKeyStep,
  type ListContext,
} from './lists';

interface OptionsState {
  identity: IdentityInfo | null;
  conversations: ConversationSettings[];
  oldKeys: IdentityInfo[];
  preferences: Preferences;
}

const BITS_HINT: Record<RsaBits, string> = { 2048: 'tạo nhanh', 3072: 'nên dùng', 4096: 'tạo lâu hơn' };
const SEND_NEW_KEY = 'Hãy gửi public key mới cho tất cả những người bạn chat.';

/** Starts the options page in the current document. Resolves after the first load. */
export async function startOptionsPage({ call, onStateChanged }: PageDeps): Promise<void> {
  const ref = <T extends HTMLElement = HTMLElement>(name: string): T => byRef<T>(document, name);
  const bits = ref<HTMLSelectElement>('bits');
  const generate = ref<HTMLButtonElement>('generate');
  const privatePem = ref<HTMLTextAreaElement>('private-pem');
  const publicPem = ref<HTMLTextAreaElement>('public-pem');
  const downloadPrivate = ref<HTMLButtonElement>('download-private');
  const importButton = ref<HTMLButtonElement>('import');
  const codeBlock = ref<HTMLButtonElement>('code-block');

  let generating = false;

  const page = new PageController<OptionsState>({
    status: ref('status'),
    fetch: async () => {
      const [state, oldKeys] = await Promise.all([call('state.get', {}), call('identity.listOld', {})]);
      return { ...state, oldKeys };
    },
    render,
  });

  bits.replaceChildren(
    ...RSA_SIZES.map((size) => h('option', { text: `${size} bit (${BITS_HINT[size]})`, attrs: { value: size } })),
  );
  bits.value = String(DEFAULT_RSA_BITS);

  function note(name: string, step: string, text: string): void {
    ref(name).replaceChildren(...(page.armed === step ? [confirmNote(text, () => page.disarm())] : []));
  }

  function render(): void {
    const { state, busy, armed } = page;
    const identity = state?.identity ?? null;
    const locked = busy || !state;

    ref('load-state').hidden = state !== null;
    ref('load-text').textContent = page.loadError ?? 'Đang tải…';
    ref('reload').hidden = page.loadError === null;
    ref('identity-empty').hidden = !state || identity !== null;
    ref('identity').hidden = identity === null;
    ref('identity-fingerprint').textContent = identity ? formatFingerprint(identity.fingerprint) : '';
    ref('identity-meta').textContent = identity
      ? `RSA ${identity.bits} bit, ${identity.origin === 'generated' ? 'tạo' : 'nhập'} ngày ${formatDate(identity.createdAt)}`
      : '';
    ref('import-note').hidden = identity === null;

    for (const name of ['copy-public', 'download-public', 'download-private', 'import', 'generate', 'bits', 'private-file', 'public-file']) {
      ref<HTMLButtonElement | HTMLInputElement | HTMLSelectElement>(name).disabled = locked;
    }
    const currentStep = backupCurrentStep(identity?.fingerprint ?? '');
    const confirmingBackup = armed === currentStep;
    downloadPrivate.textContent = confirmingBackup ? 'Tôi hiểu, tải private.pem' : 'Sao lưu private key';
    downloadPrivate.classList.toggle('danger', confirmingBackup);
    note('download-note', currentStep, BACKUP_WARNING);
    generate.classList.toggle('primary', identity === null);
    generate.textContent = generating ? 'Đang tạo…' : armed === 'generate' ? 'Tôi hiểu, tạo khoá mới' : 'Tạo khoá';
    note(
      'generate-note',
      'generate',
      'Khoá hiện tại được giữ lại để đọc tin cũ. Nhưng bạn phải gửi public key mới cho tất cả mọi người, vì họ vẫn đang dùng khoá hiện tại.',
    );

    const context: ListContext = { busy, armed, onCancel: () => page.disarm() };
    const oldKeys = state?.oldKeys ?? [];
    ref('old-keys').hidden = oldKeys.length === 0;
    ref('old-key-list').replaceChildren(
      ...oldKeys.map((key) =>
        oldKeyRow(key, context, {
          onBackup: (event) => backUpOld(key.fingerprint, event),
          onDelete: (event) => deleteOld(key.fingerprint, event),
        }),
      ),
    );

    // Sorted by name, because a switch that moves away after a click is easy to hit twice.
    const conversations = [...(state?.conversations ?? [])].sort((a, b) => a.title.localeCompare(b.title, 'vi'));
    ref('conversation-empty').hidden = !state || conversations.length > 0;
    ref('conversation-list').replaceChildren(
      ...conversations.map((conversation) =>
        conversationRow(conversation, context, {
          onToggle: () => toggle(conversation),
          onDelete: (event) => deleteConversation(conversation.id, event),
        }),
      ),
    );

    // Without the data there is no telling whether it is on.
    codeBlock.hidden = !state;
    codeBlock.disabled = locked;
    codeBlock.setAttribute('aria-checked', String(state?.preferences.codeBlock ?? false));
    ref('code-block-state').textContent = state?.preferences.codeBlock ? 'Bật' : 'Tắt';
  }

  function backUpOld(fingerprint: string, event: MouseEvent): void {
    if (!page.confirm(backupStep(fingerprint), event)) return;
    void page.run('', async () => {
      const name = `private-cu-${fingerprint.slice(0, 8)}.pem`;
      downloadText(name, (await call('identity.exportPrivatePem', { fingerprint })).pem);
      return `Đã tải ${name}. Hãy cất file ở nơi an toàn.`;
    });
  }

  function deleteOld(fingerprint: string, event: MouseEvent): void {
    if (!page.confirm(oldKeyStep(fingerprint), event)) return;
    void page.run('Đang xoá…', async () => {
      await call('identity.deleteOld', { fingerprint });
      return 'Đã xoá khoá cũ.';
    });
  }

  function deleteConversation(conversationId: string, event: MouseEvent): void {
    if (!page.confirm(conversationStep(conversationId), event)) return;
    void page.run('Đang xoá…', async () => {
      await call('conversation.delete', { conversationId });
      return 'Đã xoá cuộc chat khỏi danh sách.';
    });
  }

  function toggle({ id, title, enabled }: ConversationSettings): void {
    void page.run('', async () => {
      const saved = await call('conversation.setEnabled', { conversation: { id, title }, enabled: !enabled });
      return toggledText(saved.enabled);
    });
  }

  generate.addEventListener('click', (event) => {
    if (!page.state || page.busy) return;
    const replacing = page.state.identity !== null;
    if (replacing && !page.confirm('generate', event)) return;
    const size = RSA_SIZES.find((value) => String(value) === bits.value) ?? DEFAULT_RSA_BITS;
    generating = true;
    void page.run('Đang tạo khoá, có thể mất vài giây…', async () => {
      try {
        await call('identity.generate', { bits: size });
      } finally {
        generating = false;
      }
      return replacing
        ? `Đã tạo khoá mới. ${SEND_NEW_KEY}`
        : 'Đã tạo khoá. Bây giờ hãy mở cuộc chat trên Teams web và gửi public key của bạn.';
    });
  });

  /** A private key put in the public field by mistake must not stay readable on the screen. */
  function maskPublicField(): void {
    publicPem.classList.toggle('secret', HOLDS_PRIVATE_KEY.test(publicPem.value));
  }
  publicPem.addEventListener('input', maskPublicField);

  importButton.addEventListener('click', () => {
    if (!page.state) return;
    const previous = page.state.identity?.fingerprint;
    void page.run('Đang nhập khoá…', async () => {
      const privateText = privatePem.value;
      const publicText = publicPem.value;
      if (!privateText.trim()) throw new PageError('Hãy dán private key hoặc chọn file private.pem trước.');
      let identity: IdentityInfo;
      try {
        identity = await call('identity.import', {
          privatePem: privateText,
          ...(publicText.trim() ? { publicPem: publicText } : {}),
        });
      } catch (error) {
        if (HOLDS_PRIVATE_KEY.test(publicPem.value)) publicPem.value = '';
        maskPublicField();
        throw error;
      }
      privatePem.value = '';
      publicPem.value = '';
      if (previous === undefined) {
        return 'Đã nhập khoá. Bây giờ hãy mở cuộc chat trên Teams web và gửi public key của bạn.';
      }
      return previous === identity.fingerprint
        ? 'Đây chính là khoá bạn đang dùng.'
        : 'Đã nhập khoá và dùng khoá này từ bây giờ. Hãy gửi public key mới cho những ai chưa có.';
    });
  });

  function loadFile(inputRef: string, field: HTMLTextAreaElement): void {
    const input = ref<HTMLInputElement>(inputRef);
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      if (!file) return;
      void page
        .run('Đang đọc file…', async () => {
          const text = await readKeyFile(file);
          if (field === publicPem && HOLDS_PRIVATE_KEY.test(text)) throw new AppError('PRIVATE_KEY_GIVEN');
          field.value = text;
          maskPublicField();
          return 'Đã đọc file. Bấm "Nhập khoá" để dùng khoá này.';
        })
        // Lets the same file be picked again after it was changed.
        .finally(() => (input.value = ''));
    });
  }
  loadFile('private-file', privatePem);
  loadFile('public-file', publicPem);

  ref('copy-public').addEventListener('click', () => {
    void page.run('', async () => {
      const { pem } = await call('publicKey.exportPem', {});
      try {
        await navigator.clipboard.writeText(pem);
      } catch {
        throw new PageError('Không chép được. Hãy dùng nút "Tải public.pem".');
      }
      return 'Đã chép public key.';
    });
  });

  ref('download-public').addEventListener('click', () => {
    void page.run('', async () => {
      downloadText('public.pem', (await call('publicKey.exportPem', {})).pem);
      return 'Đã tải public.pem. File này gửi cho người khác được.';
    });
  });

  downloadPrivate.addEventListener('click', (event) => {
    const fingerprint = page.state?.identity?.fingerprint;
    if (!fingerprint || !page.confirm(backupCurrentStep(fingerprint), event)) return;
    void page.run('', async () => {
      downloadText('private.pem', (await call('identity.exportPrivatePem', { fingerprint })).pem);
      return 'Đã tải private.pem. Hãy cất file ở nơi an toàn.';
    });
  });

  codeBlock.addEventListener('click', () => {
    const preferences = page.state?.preferences;
    if (!preferences) return;
    void page.run('', async () => {
      const saved = await call('preferences.set', { ...preferences, codeBlock: !preferences.codeBlock });
      return saved.codeBlock ? 'Phần mã sẽ được gửi trong khối code.' : 'Phần mã sẽ được gửi như chữ thường.';
    });
  });

  startDecryptPanel({ open: async (wire) => (await call('message.decrypt', { wire })).text });

  ref('reload').addEventListener('click', () => void page.load());
  onStateChanged(() => void page.load());
  page.render();
  await page.load();
}
