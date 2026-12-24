// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EditorBridge } from '../../../src/content/teams/editor-bridge';
import { createTeamsPage } from '../../../src/content/teams/page';
import type { TeamsPage } from '../../../src/content/contracts';
import { h } from '../../../src/content/ui/dom';
import { containsMarker, wireLines } from '../../../src/shared/wire';
import { ANN, BOB, buildFooter, message, OLD_WIRE, showChat, WIRE } from './fixture';

const NONE = { header: null, tab: null, button: null };
let bridge: { [K in keyof EditorBridge]: ReturnType<typeof vi.fn<EditorBridge[K]>> };
let page: TeamsPage;

beforeEach(() => {
  const yes = () => vi.fn(() => true);
  bridge = { probe: yes(), stash: yes(), write: yes(), clear: yes(), restore: yes() };
  page = createTeamsPage({ doc: document, win: window, bridge });
  document.body.replaceChildren();
  document.title = '';
});

describe('composer', () => {
  it('finds the footer and its editor', () => {
    const { footer, editor } = showChat(ANN);
    expect(page.composer()).toEqual({ footer, editor });
  });

  it('is null without a footer, without an editor, and inside display: none', () => {
    expect(page.composer()).toBeNull();
    const { editor, area, footer } = showChat(ANN);
    area.style.display = 'none';
    expect(page.composer()).toBeNull();
    area.style.display = '';
    expect(page.composer()?.footer).toBe(footer);
    editor.remove();
    expect(page.composer()).toBeNull();
  });

  it('still finds a footer that our own code covers', () => {
    const { footer } = showChat(ANN);
    footer.setAttribute('data-tce-covered', '');
    footer.setAttribute('inert', '');
    footer.style.cssText = 'height: 0; opacity: 0; overflow: hidden';
    expect(page.composer()?.footer).toBe(footer);
  });

  it('skips a hidden footer for the one on screen', () => {
    const { area } = showChat(ANN);
    const second = buildFooter(BOB);
    area.style.display = 'none';
    document.body.append(second.footer);
    expect(page.composer()?.footer).toBe(second.footer);
  });
});

describe('conversation', () => {
  it.each([
    ['send button', { header: null, tab: null }],
    ['header', { button: null, tab: null }],
    ['Chat tab', { header: null, button: null }],
  ])('takes the id from the %s alone', (_name, options) => {
    showChat(ANN, options);
    expect(page.conversation()).toEqual({ kind: 'ready', id: ANN, title: 'Ann Lee', type: 'direct' });
  });

  it('takes the id from another element of the footer', () => {
    const { footer } = showChat(ANN, NONE);
    footer.append(h('span', { attrs: { 'data-track-thread-id': ANN } }));
    expect(page.conversation()).toMatchObject({ kind: 'ready', id: ANN });
  });

  it.each([
    ['48:notes', 'self'],
    ['19:a_b@unq.gbl.spaces', 'direct'],
    ['19:a@p2p.thread.skype', 'direct'],
    ['19:a@thread.v2', 'group'],
    ['19:meeting_a@thread.v2', 'group'],
    // One-to-one chats of personal accounts.
    ['19:uni01_a7x0q@thread.v2', 'direct'],
    ['19:a@thread.tacv2', 'channel'],
    ['19:a@thread.skype', 'channel'],
  ])('knows the type of %s', (id, type) => {
    showChat(id);
    expect(page.conversation()).toMatchObject({ kind: 'ready', id, type });
  });

  it.each([
    ['header', { header: BOB }],
    ['Chat tab', { tab: BOB }],
    ['send button', { button: BOB }],
  ])('is switching when the %s names another chat', (_name, options) => {
    showChat(ANN, options);
    const status = page.conversation();
    expect(status.kind).toBe('switching');
    expect(status.kind === 'switching' && [...status.ids].sort()).toEqual([ANN, BOB]);
  });

  it('is switching between a new chat and an existing one', () => {
    showChat('19:preview-1234', { header: ANN });
    expect(page.conversation().kind).toBe('switching');
  });

  it('ignores a header that is not on screen', () => {
    const { area } = showChat(ANN);
    const old = h('div', { attrs: { id: `chat-header-${BOB}`, style: 'display: none' } });
    area.before(old);
    expect(page.conversation()).toMatchObject({ kind: 'ready', id: ANN });
  });

  it('recognises a chat that does not exist yet', () => {
    showChat('19:preview-1234');
    expect(page.conversation()).toEqual({ kind: 'preview' });
  });

  it.each(['title', '19:a@evil.example', '19:a b@thread.v2', 'x19:a@thread.v2', '19:a@thread.v2;x', '48:other'])(
    'does not accept "%s" as an id',
    (id) => {
      showChat(id);
      expect(page.conversation()).toMatchObject({ kind: 'ready', id: 'title:ann lee' });
    },
  );

  it('builds an id from the title: NFC, lower case, single spaces', () => {
    showChat(ANN, { ...NONE, title: '  Nguye\u0302\u0303n \n  Văn  A ' });
    expect(page.conversation()).toEqual({ kind: 'ready', id: 'title:nguyễn văn a', title: 'Nguye\u0302\u0303n Văn A', type: 'direct' });
  });

  it.each([
    ['(3) Chat | Ann Lee | Microsoft Teams', 'Ann Lee'],
    ['Chat | Ann | Sales | Microsoft Teams', 'Ann | Sales'],
    ['(1) Chat | Ann Lee | Microsoft Teams (free)', 'Ann Lee'],
  ])('reads the name from the document title "%s"', (documentTitle, title) => {
    showChat(ANN, { ...NONE, title: null });
    document.title = documentTitle;
    expect(page.conversation()).toMatchObject({ kind: 'ready', title });
  });

  it.each(['', 'Microsoft Teams', 'Microsoft Teams (free)', 'Chat | Microsoft Teams'])('is unknown when only "%s" is there', (documentTitle) => {
    document.title = documentTitle;
    expect(page.conversation()).toEqual({ kind: 'unknown' });
  });
});

describe('composerText', () => {
  const read = (...children: Node[]): string => {
    const { footer, editor } = showChat(ANN);
    editor.replaceChildren(...children);
    return page.composerText({ footer, editor });
  };
  const filler = (): HTMLElement => h('br', { attrs: { 'data-cke-filler': 'true' } });

  it('is empty for an empty box', () => {
    expect(read(h('p', {}, filler()))).toBe('');
    expect(read(h('p', {}, '\u2060\u200b\u00a0'))).toBe('');
    expect(read()).toBe('');
  });

  it('keeps one line per paragraph, empty ones too', () => {
    expect(read(h('p', { text: 'a' }), h('p', {}, filler()), h('p', { text: 'b' }))).toBe('a\n\nb');
  });

  it('keeps line breaks but not fillers', () => {
    expect(read(h('p', {}, 'a', h('br'), 'b', h('br'), filler()))).toBe('a\nb\n');
  });

  it('reads formatting, mentions and emoji, and skips other images', () => {
    expect(
      read(h('p', {}, 'Hi ', h('strong', { text: 'big' }), ' ', h('span', { attrs: { itemtype: 'http://schema.skype.com/Mention' }, text: 'Ann' }),
        h('img', { attrs: { itemtype: 'http://schema.skype.com/Emoji', alt: '🙂' } }), h('img', { attrs: { alt: 'photo' } }))),
    ).toBe('Hi big Ann🙂');
  });

  it('puts "- " before list items, nested ones too', () => {
    expect(
      read(h('ul', {}, h('li', {}, h('span', { text: 'a' }), h('ul', {}, h('li', { text: 'b' }))), h('li', {}, h('p', { text: 'c' })))),
    ).toBe('- a\n- b\n- c');
  });

  it('removes zero-width characters and turns no-break spaces into spaces', () => {
    expect(read(h('p', { text: '\ufeffa\u200bb\u2060\u00a0c\u200d' }))).toBe('ab c');
  });

  it('keeps an emoji made of several joined ones whole', () => {
    expect(read(h('p', { text: '👩\u200d💻' }))).toBe('👩\u200d💻');
  });

  it('reads a code block line by line, without the name of its language', () => {
    const code = (...inner: Node[]): HTMLElement => h('pre', { attrs: { itemid: 'codeBlockEditor-1' } }, h('code', {}, ...inner));
    const label = (): HTMLElement => h('div', { attrs: { 'data-tid': 'code-block-editor-deserialized-language' }, text: 'Plain Text' });
    const lines = (): Node[] => [document.createTextNode('a'), h('br'), document.createTextNode('b')];
    expect(read(h('p', { text: 'x' }), code(...lines()), h('p', { text: 'y' }))).toBe('x\na\nb\ny');
    expect(read(h('p', { text: 'x' }), label(), code(...lines()))).toBe('x\na\nb');
    // Whatever Teams calls the box around the code, the code in it is what somebody has written.
    expect(read(h('div', { attrs: { 'data-tid': 'code-block-editor' } }, label(), code(...lines())))).toBe('a\nb');
    const named = code(...lines());
    named.setAttribute('data-tid', 'code-block');
    expect(read(named)).toBe('a\nb');
  });

  it('ignores white space between blocks and the editor\'s own helpers', () => {
    expect(
      read(document.createTextNode('\n  '), h('p', { text: 'a' }), document.createTextNode('\n  '),
        h('div', { class: 'ck-fake-selection-container', text: 'image widget' })),
    ).toBe('a');
  });
});

describe('holdsCode', () => {
  const { code } = wireLines(WIRE);
  const holds = (...children: Node[]): boolean => {
    const { footer, editor } = showChat(ANN);
    editor.replaceChildren(...children);
    return page.holdsCode({ footer, editor }, code);
  };
  const block = (text: string): HTMLElement => h('pre', {}, h('code', { text }));

  it('is true only when the box has a block with exactly that code', () => {
    expect(holds(h('p', { text: 'x' }), block(code))).toBe(true);
    expect(holds(h('p', { text: 'x' }), block(`\u200b${code}\u00a0`))).toBe(true);
    expect(holds(h('p', { text: code }))).toBe(false);
    expect(holds(block(`${code} và chữ khác`))).toBe(false);
    expect(holds(block(code.slice(0, -1)))).toBe(false);
    expect(holds()).toBe(false);
  });
});

describe('boxChatId', () => {
  it('is what the send button of that box says, whatever chat the header names', () => {
    const { footer } = showChat(ANN);
    const second = buildFooter(BOB);
    document.body.append(second.footer);
    expect(page.boxChatId(footer)).toBe(ANN);
    expect(page.boxChatId(second.footer)).toBe(BOB);
  });

  it('knows a send button with another name by the chat it names', () => {
    const { footer, button } = buildFooter(BOB);
    button.setAttribute('data-tid', 'callingSidePanel-send');
    expect(page.boxChatId(footer)).toBe(BOB);
  });

  it('is null when the button is missing, names nothing, or names something that is no chat', () => {
    expect(page.boxChatId(buildFooter().footer)).toBeNull();
    expect(page.boxChatId(buildFooter('oops').footer)).toBeNull();
    const { footer, button } = buildFooter(ANN);
    button.remove();
    expect(page.boxChatId(footer)).toBeNull();
  });
});

describe('writtenText', () => {
  const read = (...children: Node[]): string => {
    const { footer, editor } = showChat(ANN);
    editor.replaceChildren(...children);
    const before = editor.innerHTML;
    const written = page.writtenText({ footer, editor });
    expect(editor.innerHTML).toBe(before);
    return written;
  };
  const quote = (text: string): HTMLElement =>
    h('div', { attrs: { 'data-tid': 'quoted-reply-card' } }, h('span', { text: 'Bob' }), h('div', { text }));

  it('is the whole text when none of it is encrypted, a quoted plain message included', () => {
    expect(read(h('p', { text: ' a ' }), h('p', { text: 'b' }))).toBe(' a \nb');
    expect(read(quote('chào'), h('p', { text: 'trả lời' }))).toBe('Bob\nchào\ntrả lời');
    expect(read(h('p'))).toBe('');
  });

  it('leaves out the card of a quoted encrypted message, also when it is cut off', () => {
    for (const wire of [WIRE, OLD_WIRE]) {
      expect(read(quote(wire), h('p', { text: 'trả lời' }))).toBe('trả lời');
      expect(read(quote(`${wire.slice(0, -4)}…`), h('p', { text: 'một' }), h('p', { text: 'hai' }))).toBe('một\nhai');
      expect(read(quote(wire), h('p'))).toBe('');
    }
  });

  it('leaves out encrypted text in markup it does not know', () => {
    for (const wire of [WIRE, OLD_WIRE]) {
      expect(read(h('blockquote', { text: wire }), h('p', { text: 'trả lời' }))).toBe('trả lời');
      expect(read(h('p', { text: wire }))).toBe('');
      const rest = read(h('p', { text: `xem ${wire} nhé ${wire}` }));
      expect(containsMarker(rest)).toBe(false);
      expect(rest).not.toContain('QUJD');
    }
    const { marker, code } = wireLines(WIRE);
    expect(read(h('p', { text: marker }), h('pre', {}, h('code', { text: code })), h('p', { text: 'trả lời' }))).toBe('trả lời');
  });
});

describe('hasAttachments', () => {
  it('sees files and foreign images, not emoji', () => {
    const { footer, editor } = showChat(ANN);
    const has = (): boolean => page.hasAttachments({ footer, editor });
    expect(has()).toBe(false);
    editor.append(h('img', { attrs: { itemtype: 'http://schema.skype.com/Emoji', alt: '🙂' } }));
    expect(has()).toBe(false);
    const image = h('img');
    editor.append(image);
    expect(has()).toBe(true);
    image.remove();
    footer.append(h('div', { attrs: { 'data-tid': 'file-well' } }, h('div', { attrs: { role: 'group' } })));
    expect(has()).toBe(true);
  });
});

describe('clearComposer', () => {
  it('reports what the box holds, not what the bridge says', () => {
    const { footer, editor } = showChat(ANN);
    editor.replaceChildren(h('p', { text: 'x' }));
    expect(page.clearComposer({ footer, editor })).toBe(false);
    bridge.clear.mockImplementation((element) => (element.replaceChildren(), true));
    expect(page.clearComposer({ footer, editor })).toBe(true);
  });

  it('deletes like a key press when the bridge cannot', () => {
    const { footer, editor } = showChat(ANN);
    editor.replaceChildren(h('p', { text: 'x' }));
    bridge.clear.mockReturnValue(false);
    editor.addEventListener('beforeinput', (event) => {
      if (event.inputType === 'deleteContentBackward') editor.replaceChildren();
    });
    expect(page.clearComposer({ footer, editor })).toBe(true);
  });
});

describe('diagnostics', () => {
  const byName = (): Map<string, { ok: boolean; detail: string }> =>
    new Map(page.diagnostics().map(({ name, ok, detail }) => [name, { ok, detail }]));

  it('is all ok on a normal page and names no person, id or text', () => {
    const { list } = showChat(ANN);
    list.append(message('1', 'secret one'), message('2', 'secret two'));
    const items = page.diagnostics();
    expect(items).toHaveLength(6);
    expect(items.filter((item) => !item.ok)).toEqual([]);
    expect(byName().get('Danh sách tin')?.detail).toContain('2');
    expect(byName().get('Mã cuộc chat')?.detail).toContain('nút gửi');
    expect(JSON.stringify(items)).not.toMatch(/Ann|secret|19:/);
  });

  it('reports everything missing on an empty page', () => {
    expect(page.diagnostics().map((item) => item.ok)).toEqual(Array(6).fill(false));
    expect(bridge.probe).not.toHaveBeenCalled();
  });

  it('reports a dead bridge and a page that names two chats', () => {
    showChat(ANN, { tab: BOB });
    bridge.probe.mockReturnValue(false);
    expect(byName().get('Trình soạn thảo')?.ok).toBe(false);
    expect(byName().get('Mã cuộc chat')?.ok).toBe(false);
    expect(byName().get('Ô soạn tin')?.ok).toBe(true);
  });

  it('reports messages whose bubble was not found', () => {
    const { list } = showChat(ANN);
    list.append(h('div', { attrs: { 'data-message-content': '' }, text: 'x' }));
    expect(byName().get('Danh sách tin')?.ok).toBe(true);
    expect(byName().get('Khung tin')?.ok).toBe(false);
  });
});
