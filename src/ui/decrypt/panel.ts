/** The form that opens one pasted message: a section of the options page, and most of giai-ma.html. */
import { byRef } from '../../content/ui/dom';
import { errorCodeOf } from '../../shared/errors';
import { findWire } from '../../shared/wire';
import { errorText, PageError } from '../errors';

/** The background refuses more. One message is never longer than MAX_WIRE_CHARS. */
const MAX_PASTED_CHARS = 200_000;
export const HOLDS_PRIVATE_KEY = /PRIVATE KEY/;

export interface DecryptPanel {
  /** Drops the result, the error and whatever is still running. */
  clear(): void;
  /** Shows an error in place of a result. */
  fail(text: string): void;
}

/** Throws when there is no message in `text`, with a reason that fits something pasted. */
function checkPasted(text: string): void {
  if (!text.trim()) throw new PageError('Hãy dán phần mã vào ô trước.');
  if (HOLDS_PRIVATE_KEY.test(text)) {
    throw new PageError('Đây là private key, không phải tin. Hãy xoá nó khỏi ô này và đừng gửi cho bất kỳ ai.');
  }
  if (text.length > MAX_PASTED_CHARS) throw new PageError('Đoạn chữ này quá dài. Hãy chép từng tin một.');
  const wire = findWire(text);
  if (!wire) {
    throw new PageError('Không thấy phần mã nào trong đoạn chữ này. Hãy chép cả khối code của tin, từ "E1{" đến hết dấu "}".');
  }
  if (wire.kind === 'public-key') throw new PageError('Đây là public key, không phải tin mã hoá.');
}

/** `open` gets the text as it was pasted and returns the message in it. */
export function startDecryptPanel({ open }: { open(text: string): Promise<string> }): DecryptPanel {
  const input = byRef<HTMLTextAreaElement>(document, 'cipher-input');
  const button = byRef(document, 'decrypt');
  const result = byRef(document, 'decrypt-result');
  const output = byRef(document, 'decrypt-output');
  const errorLine = byRef(document, 'decrypt-error');
  const copyNote = byRef(document, 'copy-note');

  /** Changes whenever what is shown, or about to be, no longer belongs to the text. */
  let turn = {};
  let running = false;

  function clear(): void {
    turn = {};
    running = false;
    result.hidden = true;
    output.textContent = '';
    errorLine.textContent = '';
    copyNote.textContent = '';
  }

  function fail(text: string): void {
    clear();
    errorLine.textContent = text;
  }

  async function decrypt(): Promise<void> {
    if (running) return;
    clear();
    running = true;
    const mine = turn;
    try {
      checkPasted(input.value);
      const text = await open(input.value);
      if (mine !== turn) return;
      output.textContent = text;
      result.hidden = false;
      running = false;
    } catch (error) {
      if (mine !== turn) return;
      const damaged = errorCodeOf(error) === 'CORRUPT';
      fail(damaged ? `${errorText(error)} Hãy chép lại cả khối code của tin rồi thử lại.` : errorText(error));
    }
  }

  async function copy(): Promise<void> {
    const mine = turn;
    let note = 'Đã chép nội dung.';
    try {
      await navigator.clipboard.writeText(output.textContent ?? '');
    } catch {
      note = 'Không chép được. Nội dung đã được chọn sẵn, hãy chép bằng Ctrl+C hoặc menu của máy.';
      if (mine === turn) getSelection()?.selectAllChildren(output);
    }
    if (mine === turn) copyNote.textContent = note;
  }

  input.addEventListener('input', () => {
    clear();
    // A private key pasted here by mistake must not stay readable on the screen.
    input.classList.toggle('secret', HOLDS_PRIVATE_KEY.test(input.value));
  });
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)) return;
    event.preventDefault();
    if (!event.repeat) void decrypt();
  });
  button.addEventListener('click', () => void decrypt());
  byRef(document, 'copy-output').addEventListener('click', () => void copy());

  return { clear, fail };
}
