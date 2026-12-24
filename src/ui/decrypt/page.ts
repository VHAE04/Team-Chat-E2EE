import { byRef } from '../../content/ui/dom';
import type { CryptoApi } from '../../crypto/contract';
import { errorCodeOf } from '../../shared/errors';
import { errorText, PageError } from '../errors';
import { readSmallFile } from '../options/files';
import { startDecryptPanel } from './panel';

const NO_CRYPTO =
  'Trình duyệt không cho giải mã ở địa chỉ này, thường vì địa chỉ bắt đầu bằng http:// nên không an toàn. Hãy lưu trang này thành file trên máy rồi mở file đó, hoặc mở trang qua địa chỉ https://.';
const NOT_FOR_THIS_KEY =
  'Tin này được mã hoá cho khoá khác, nên private key này không mở được. Nếu bạn còn file private key khác hoặc cũ hơn, hãy thử file đó.';

/** Starts the stand-alone page in the current document. */
export function startDecryptPage(crypto: Pick<CryptoApi, 'readKeyPair' | 'decryptWire'>): void {
  const notice = byRef(document, 'notice');
  const file = byRef<HTMLInputElement>(document, 'private-file');
  const privatePem = byRef<HTMLTextAreaElement>(document, 'private-pem');
  const fileNote = byRef(document, 'file-note');

  if (!globalThis.crypto?.subtle) {
    notice.textContent = NO_CRYPTO;
    for (const control of document.querySelectorAll<HTMLButtonElement | HTMLInputElement | HTMLTextAreaElement>(
      'button, input, textarea',
    )) {
      control.disabled = true;
    }
    return;
  }
  notice.hidden = true;

  /** Ends when the files picked so far have been read, so that the button may be pressed at once. */
  let reading: Promise<void> = Promise.resolve();

  const panel = startDecryptPanel({
    open: async (text) => {
      await reading;
      if (!privatePem.value.trim()) throw new PageError('Hãy chọn file private.pem hoặc dán private key trước.');
      try {
        return await crypto.decryptWire(text, [await crypto.readKeyPair(privatePem.value)]);
      } catch (error) {
        throw errorCodeOf(error) === 'NOT_FOR_ME' ? new PageError(NOT_FOR_THIS_KEY) : error;
      }
    },
  });

  file.addEventListener('change', () => {
    const picked = file.files?.[0];
    if (!picked) return;
    panel.clear();
    // The key from before must not be used in place of a file that cannot be read.
    privatePem.value = '';
    fileNote.textContent = '';
    reading = reading.then(async () => {
      try {
        privatePem.value = await readSmallFile(picked);
        fileNote.textContent = `Đã đọc file ${picked.name}.`;
      } catch (error) {
        privatePem.value = '';
        panel.fail(errorText(error));
      } finally {
        // Lets the same file be picked again after it was changed.
        file.value = '';
      }
    });
  });

  privatePem.addEventListener('input', () => {
    panel.clear();
    fileNote.textContent = '';
  });

  // The browser may keep a page it has left in memory and show it again with everything in it.
  addEventListener('pagehide', () => {
    panel.clear();
    privatePem.value = '';
    fileNote.textContent = '';
  });
}
