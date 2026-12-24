// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { LEGACY_MARKER, MARKER } from '../../../src/shared/constants';
import { AppError, describeError } from '../../../src/shared/errors';
import {
  BLOCK_ANCHOR, codeMessage, hosts, html, KEY_WIRE, message, pre, ref, setup, settle, stillVisible, textOf, THEIR_KEY,
  WIRE_A, WIRE_B,
} from './support';

const LEGACY_A = `${LEGACY_MARKER}E1QUFB`;
const LANGUAGE = '<span data-tid="code-block-editor-deserialized-language">Plain text</span>';
const ICON = '<svg viewBox="0 0 16 16"><path d="M0 0h16v16z"></path></svg>';
const QUOTE = (text: string) =>
  `<div role="group" data-message-object=""><div data-tid="quoted-reply-card"><span>An</span>${text}</div></div>`;

const decrypts = { 'message.decrypt': ({ wire }: { wire: string }) => ({ text: wire === WIRE_A ? 'chào A' : 'chào B' }) };

async function read(inner: string) {
  const page = setup(decrypts);
  const shown = message(inner);
  page.reader.scan(document);
  await settle();
  return { ...page, ...shown, inner };
}

/** The code in as many elements as a highlighter would make of it. */
const inSpans = (code: string) => code.replace(/&\w+;|[^&]/g, (part) => `<span class="hljs-x">${part}</span>`);
const cut = (code: string, by: string) => `${code.slice(0, 4)}${by}${code.slice(4)}`;

const BLOCKS: [string, (code: string) => string][] = [
  ['as Teams keeps it, after an empty paragraph', (code) => BLOCK_ANCHOR + pre(code)],
  ['alone', (code) => `<pre><code>${code}</code></pre>`],
  ['with empty paragraphs around it', (code) => `<p>&nbsp;</p>${BLOCK_ANCHOR}${pre(code)}<p><br></p>`],
  ['with the name of the language', (code) => `<div>${LANGUAGE}${pre(code)}</div>`],
  ['with the name of the language beside it', (code) => BLOCK_ANCHOR + LANGUAGE + pre(code)],
  ['with a name of the language that nothing marks', (code) => `<div><div>Plain text</div>${pre(code)}</div>`],
  ['with such a name beside it', (code) => `<div>Plain text</div>${pre(code)}`],
  ['in an element that is called a code block as a whole', (code) => `<div data-tid="code-block-editor-deserialized">${LANGUAGE}${pre(code)}</div>`],
  ['in lines that are called parts of a code block', (code) => pre(`<div data-tid="code-block-line">${code}</div>`)],
  ['in an element without pre and code', (code) => `<div data-tid="code-block-viewer"><div>${code}</div></div>`],
  ['with a button that says so', (code) => `<div>${LANGUAGE}<button>Copy</button>${pre(code)}</div>`],
  ['with a button that is only an icon', (code) => `<div>${pre(code)}<button aria-label="Kopieren">${ICON}</button></div>`],
  ['with a button that is no button to HTML', (code) => `<div><div role="button" tabindex="0">Copy</div>${pre(code)}</div>`],
  ['with a button before it, beside it', (code) => `<button>Kopieren</button>${pre(code)}`],
  ['with a button after it, beside it', (code) => `${pre(code)}<button>Sao chép</button>`],
  ['with an icon in a box after it, beside it', (code) => `${pre(code)}<div><button aria-label="Kopieren">${ICON}</button></div>`],
  ['with a button that only its data-tid explains', (code) => `${pre(code)}<button data-tid="code-block-copy">Kopieren</button>`],
  ['with a marked box that has nothing but a button', (code) => `${pre(code)}<div data-tid="code-block-tools"><button>Kopieren</button></div>`],
  ['with the line number in an element', (code) => pre(`<span class="line-number">1</span><span>${code}</span>`)],
  ['with the line number in a column', (code) => `<table><tbody><tr><td>1</td><td>${pre(code)}</td></tr></tbody></table>`],
  ['with the line number as text', (code) => pre(`1 ${code}`)],
  ['with a language and a line number', (code) => `<div>Plain text<button>Copy</button>${pre(`1\n${code}`)}</div>`],
  ['in many highlighted pieces', (code) => pre(inSpans(code))],
  ['broken by <br>', (code) => pre(cut(code, '<br>'))],
  ['broken into <div>', (code) => pre(`<div>${cut(code, '</div><div>')}</div>`)],
  ['with invisible characters', (code) => pre(`\u200b${cut(code, '\u200b\u2060')}\ufeff\n`)],
];

describe('an encrypted message in a code block', () => {
  it.each(BLOCKS)('is read %s, and nothing of the block stays on screen', async (_name, around) => {
    const { call, content, bubble, reader, row } = await read(codeMessage(WIRE_A, around));
    expect(call.mock.calls).toEqual([['message.decrypt', { wire: WIRE_A }]]);
    expect(textOf(content, 'message-text')).toBe('chào A');
    expect(bubble.getAttribute('data-tce-frame')).toBe('ok');
    expect(stillVisible(content)).toEqual([]);

    const plain = message(codeMessage(WIRE_A, around));
    reader.destroy();
    expect(content.innerHTML).toBe(plain.content.innerHTML);
    expect(row.querySelector('[data-tce-hidden], [data-tce-bare], [data-tce-frame]')).toBeNull();
  });

  it.each(BLOCKS)('is read in an extra wrapper, %s', async (_name, around) => {
    const { call, content } = await read(`<div data-ask-copilot-content="">${codeMessage(WIRE_A, around)}</div>`);
    expect(call.mock.calls).toEqual([['message.decrypt', { wire: WIRE_A }]]);
    expect(stillVisible(content)).toEqual([]);
  });

  it.each(BLOCKS)('is read in an extra wrapper with a quote, %s', async (_name, around) => {
    const inner = `<div data-ask-copilot-content="">${QUOTE(codeMessage(WIRE_B))}${codeMessage(WIRE_A, around)}</div>`;
    const { call, content } = await read(inner);
    expect(call.mock.calls).toEqual([['message.decrypt', { wire: WIRE_A }]]);
    const quoted = content.querySelector('[data-tid="quoted-reply-card"]')!;
    expect(quoted.closest('[data-tce-hidden]')).toBeNull();
    expect(quoted.querySelector('[data-tce-hidden]')).toBeNull();
    expect(stillVisible(content)).toEqual(stillVisible(quoted));
  });

  it('hides the empty paragraphs around the block, which would leave a gap', async () => {
    const { content } = await read(codeMessage(WIRE_A, (code) => `${BLOCK_ANCHOR}${pre(code)}<p>&nbsp;</p>`));
    expect([...content.children].filter((child) => !child.hasAttribute('data-tce-hidden'))).toEqual(hosts());
  });

  it('is read when the marker is text without a paragraph', async () => {
    const { content } = await read(`${html(MARKER)}<br>${pre('E1{QUFB}')}`);
    expect(textOf(content, 'message-text')).toBe('chào A');
    expect(content.hasAttribute('data-tce-bare')).toBe(true);
    expect(stillVisible(content)).toEqual([]);
  });

  it.each([
    ['See more', (block: string) => `${block}<button>See more</button>`],
    ['Translate', (block: string) => `<button>Translate</button>${block}`],
  ])('leaves a button of the message that is not about the code: %s', async (name, build) => {
    const { content } = await read(build(codeMessage(WIRE_A)));
    expect(textOf(content, 'message-text')).toBe('chào A');
    expect(stillVisible(content)).toEqual([`button ${name}`]);
  });

  it('is not changed again by further scans', async () => {
    const { reader, call } = await read(codeMessage(WIRE_A, BLOCKS.at(-6)![1]));
    const observer = new MutationObserver(() => undefined);
    observer.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
    reader.scan(document);
    expect(observer.takeRecords()).toEqual([]);
    expect(call).toHaveBeenCalledTimes(1);
  });
});

describe('messages with code that are not ours', () => {
  it.each([
    ['code with a label and a button', `<p>xem</p>${BLOCK_ANCHOR}<div>${LANGUAGE}<button>Copy</button>${pre('let a = {}')}</div>`],
    ['the code of a wire without the marker', pre('E1{QUFB}')],
    ['a word before the marker', `<p>đây: ${html(MARKER)}</p>${pre('E1{QUFB}')}`],
    ['a quoted message in a code block and an answer', `${QUOTE(codeMessage(WIRE_A))}<p>đồng ý</p>${pre('a = 1')}`],
    ['only a quoted message in a code block', QUOTE(codeMessage(WIRE_A))],
    ['the marker in a button', `<button>${html(MARKER)}</button>${pre('E1{QUFB}')}`],
  ])('are left exactly as they were: %s', async (_name, inner) => {
    const { reader, call } = setup(decrypts);
    message(inner);
    const before = document.documentElement.outerHTML;
    reader.scan(document);
    await settle();
    expect(document.documentElement.outerHTML).toBe(before);
    expect(call).not.toHaveBeenCalled();
  });
});

describe('spellings of one wire', () => {
  it('share one request, and all of them get the answer', async () => {
    const { reader, call } = setup(decrypts);
    const inners = [
      codeMessage(WIRE_A),
      codeMessage(WIRE_A, (code) => `<div>${LANGUAGE}${pre(`1 ${inSpans(code)}`)}</div>`),
      `<p>${html(WIRE_A)}</p>`,
      `<p>${html(LEGACY_A)}</p>`,
    ];
    const shown = inners.map((inner) => message(inner).content);
    reader.scan(document);
    await settle();
    expect(call.mock.calls).toEqual([['message.decrypt', { wire: WIRE_A }]]);
    expect(shown.map((content) => textOf(content, 'message-text'))).toEqual(Array(4).fill('chào A'));
  });

  it('keep what the message shows when Teams adds a label to the block later', async () => {
    const failing = () => {
      throw new AppError('NOT_FOR_ME');
    };
    const { reader, call } = setup({ 'message.decrypt': failing });
    const { content } = message(codeMessage(WIRE_A, (code) => `<div class="block">${pre(code)}</div>`));
    reader.scan(document);
    await settle();
    const [host] = hosts();
    ref(content, 'show-cipher')!.click();
    const label = document.createElement('div');
    label.textContent = 'Plain text';
    content.querySelector('.block')!.before(label);
    reader.scan(content);
    await settle();
    expect(hosts()).toEqual([host]);
    expect(ref(content, 'cipher-text')!.hidden).toBe(false);
    expect(stillVisible(content)).toEqual([]);
    expect(call).toHaveBeenCalledTimes(1);
  });

  it('are told apart from another message in the same element', async () => {
    const { reader, content } = await read(codeMessage(WIRE_A));
    content.querySelector('code')!.textContent = 'E1{QkJC}';
    reader.scan(content);
    await settle();
    expect(textOf(content, 'message-text')).toBe('chào B');
    expect(hosts()).toHaveLength(1);
  });
});

describe('a marker without readable code', () => {
  it.each([
    ['nothing after it', ''],
    ['an empty block', pre('')],
    ['a kind of a later version', pre('X9{QUFB}')],
    ['code that is cut off', pre('E1{QUFB')],
    ['a block with only a label and a button', `<div>${LANGUAGE}<button>Copy</button></div>`],
  ])('says so, for %s', async (_name, after) => {
    const { reader, call } = setup({});
    const { content, bubble } = message(`<p>${html(MARKER)}</p>${after}`);
    reader.scan(document);
    reader.retry();
    await settle();
    expect(textOf(content, 'label')).toBe('🔒 Không giải mã được');
    expect(textOf(content, 'message-error')).toBe(describeError('NO_CODE'));
    expect(bubble.getAttribute('data-tce-frame')).toBe('error');
    expect(stillVisible(content)).toEqual([]);
    expect(content.querySelector('pre')?.closest('[data-tce-hidden]')).not.toBeNull();
    const cipher = ref(content, 'cipher-text')!;
    expect(cipher.hidden).toBe(true);
    ref(content, 'show-cipher')!.click();
    expect(cipher.hidden).toBe(false);
    expect(cipher.textContent!.startsWith(MARKER)).toBe(true);
    expect(call).not.toHaveBeenCalled();
  });

  it('is read as soon as the code is there', async () => {
    const { reader, content } = await read(`<p>${html(MARKER)}</p>${pre('E1{QU')}`);
    expect(textOf(content, 'message-error')).toBe(describeError('NO_CODE'));
    content.querySelector('code')!.textContent = 'E1{QUFB}';
    reader.scan(content.querySelector('code')!);
    await settle();
    expect(textOf(content, 'message-text')).toBe('chào A');
  });

  it('shows the two lines of a readable message that cannot be opened', async () => {
    const { reader } = setup({ 'message.decrypt': () => Promise.reject(new AppError('CORRUPT')) });
    const { content } = message(codeMessage(WIRE_A, (code) => `<div>${LANGUAGE}${pre(`1 ${code}`)}</div>`));
    reader.scan(document);
    await settle();
    expect(textOf(content, 'message-error')).toBe(describeError('CORRUPT'));
    expect(textOf(content, 'cipher-text')).toBe(WIRE_A);
  });
});

describe('a public key in a code block', () => {
  it.each(BLOCKS)('gets its card, %s', async (_name, around) => {
    const { reader, call } = setup({ 'publicKey.inspect': () => ({ keys: [{ ...THEIR_KEY, mine: false }] }) });
    const { content, bubble } = message(codeMessage(KEY_WIRE, around));
    reader.scan(document);
    await settle();
    expect(call.mock.calls).toEqual([['publicKey.inspect', { text: KEY_WIRE }]]);
    expect(ref(content, 'key-card')).not.toBeNull();
    expect(bubble.getAttribute('data-tce-frame')).toBe('key');
    expect(stillVisible(content)).toEqual([]);
  });
});
