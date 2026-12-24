// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { MARKER } from '../../../src/shared/constants';
import { hosts, html, message, ref, settle, setup, WIRE_A, WIRE_B } from './support';

const [marker = '', code = ''] = WIRE_A.split('\n').map(html);
const [, other = ''] = WIRE_B.split('\n').map(html);
const block = (text: string) => `<pre class="language-plaintext" itemid="codeBlockEditor-1"><code>${text}</code></pre>`;

async function beside(inner: string): Promise<string | null> {
  const t = setup({ 'message.decrypt': () => ({ text: 'mật' }) });
  const { content } = message(inner);
  t.reader.scan(document);
  await settle();
  expect(ref(content, 'message-text')?.textContent).toBe('mật');
  expect(hosts(content)).toHaveLength(1);
  return ref(content, 'beside')?.textContent ?? null;
}

describe('text that is not encrypted, next to the encrypted text', () => {
  it('is shown to the reader, wherever it stands', async () => {
    expect(await beside(`<p>${marker}</p>${block(code)}<p>nhớ gọi lại nhé</p>`)).toContain('nhớ gọi lại nhé');
    expect(await beside(`<p>${marker} đọc giúp</p>${block(code)}`)).toContain('đọc giúp');
    expect(await beside(`<p>${marker}</p><p>ở giữa</p>${block(code)}`)).toContain('ở giữa');
    expect(await beside(`<p>${marker}</p><p>${code} phía sau</p>`)).toContain('phía sau');
  });

  it('includes a second encrypted message and a code block of the sender', async () => {
    expect(await beside(`<p>${marker}</p>${block(code)}<p>${marker}</p>${block(other)}`)).toContain('E1{');
    expect(await beside(`<p>${marker}</p>${block(code)}${block('rm -rf /')}`)).toContain('rm -rf /');
  });

  it('is not claimed for what Teams puts around the code, nor for a normal message', async () => {
    const label = '<div data-tid="code-block-editor-deserialized-language">Plain Text</div>';
    for (const inner of [
      `<p>${marker}</p>${block(code)}`,
      `<p>${marker}</p><p>${code}</p>`,
      `<p>${marker}</p><p itemtype="http://schema.skype.com/CodeBlockEditor">&nbsp;</p>${block(code)}<p><br></p>`,
      `<p>${marker}</p>${label}<div>Plain Text</div>${block(`<span>1</span>${code}`)}`,
      `<p>${marker}</p><div>${label}<button>Copy</button>${block(code)}</div>`,
      `<p>${html('<@@#@!#$@>')}${code.replace(/[{}]/g, '')}</p>`,
    ]) expect(await beside(inner), inner).toBeNull();
    expect(MARKER).not.toBe('');
  });
});
