import { PageError } from '../errors';

const MAX_FILE_BYTES = 200_000;
const KEY_FILE = /\.(?:pem|key|pub|txt)$/i;

/** Reads a key file the user picked. */
export async function readKeyFile(file: File): Promise<string> {
  if (!KEY_FILE.test(file.name)) throw new PageError('Chỉ nhận file .pem, .key, .pub hoặc .txt.');
  return readSmallFile(file);
}

/** As readKeyFile, whatever the name: a phone may hand over a file without its extension. */
export async function readSmallFile(file: File): Promise<string> {
  if (file.size > MAX_FILE_BYTES) throw new PageError('File quá lớn nên không phải file khoá. Giới hạn là 200 kB.');
  try {
    return await file.text();
  } catch {
    throw new PageError('Không đọc được file. Hãy chọn lại.');
  }
}

/** Saves `text` through the browser's download, without the "downloads" permission. */
export function downloadText(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/x-pem-file' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  // The browser reads the blob after the click returns.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
