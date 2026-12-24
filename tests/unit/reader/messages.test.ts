// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { AppError, describeError } from '../../../src/shared/errors';
import { MARKER } from '../../../src/shared/constants';
import { failureView } from '../../../src/content/reader/cipher-view';
import { deferred, hosts, html, message, ref, setup, settle, textOf, WIRE_A, WIRE_B } from './support';

const QUOTE = (text: string) =>
  `<div role="group" data-message-object=""><div data-tid="quoted-reply-card">${text}</div></div>`;

const decrypts = { 'message.decrypt': ({ wire }: { wire: string }) => ({ text: wire === WIRE_A ? 'chào A' : 'chào B' }) };

describe('messages that are not ours', () => {
  it.each([
    ['plain text', '<p>xin chào</p>'],
    ['marker later in the text', `<p>xem này ${html(WIRE_A)}</p>`],
    ['only the quoted message is encrypted', `${QUOTE(html(WIRE_A))}<p>đồng ý</p>`],
    ['nothing but an encrypted quote', QUOTE(`<p>${html(WIRE_A)}</p>`)],
    ['a message content inside the quote', `${QUOTE(`<div id="content-9999"><p>${html(WIRE_A)}</p></div>`)}<p>ok</p>`],
    ['half a marker', '<p>&lt;@@#@</p>'],
    ['an empty message', '<p></p>'],
  ])('leaves %s exactly as it was', async (_name, inner) => {
    const { reader, call } = setup(decrypts);
    message(inner);
    const before = document.documentElement.outerHTML;
    reader.scan(document);
    await settle();
    reader.retry();
    reader.destroy();
    expect(document.documentElement.outerHTML).toBe(before);
    expect(call).not.toHaveBeenCalled();
  });

  it('does not take a part of the page around many messages for one message', async () => {
    const { reader } = setup(decrypts);
    const { row, content } = message(`<p>${html(WIRE_A)}</p>`);
    const page = document.createElement('div');
    page.id = 'content-area';
    document.body.append(page);
    page.append(row);
    reader.scan(document);
    await settle();
    expect(page.hasAttribute('data-tce-frame')).toBe(false);
    expect(textOf(content, 'message-text')).toBe('chào A');
  });

  it('does not touch a message that is open in an editor', async () => {
    const { reader, call } = setup(decrypts);
    message(`<div contenteditable="true"><p>${html(WIRE_A)}</p></div>`);
    const before = document.body.innerHTML;
    reader.scan(document);
    await settle();
    expect(document.body.innerHTML).toBe(before);
    expect(call).not.toHaveBeenCalled();
  });
});

describe('an encrypted message', () => {
  it('is shown decrypted with a frame, next to the hidden original', async () => {
    const { reader, call } = setup({ 'message.decrypt': () => ({ text: 'dòng 1\ndòng 2' }) });
    const { bubble, content } = message(`<p>${html(WIRE_A)}</p>`);
    const p = content.querySelector('p')!;
    reader.scan(document);
    expect(bubble.getAttribute('data-tce-frame')).toBe('pending');
    await settle();
    expect(bubble.getAttribute('data-tce-frame')).toBe('ok');
    expect(textOf(content, 'message-text')).toBe('dòng 1\ndòng 2');
    expect(textOf(content, 'label')).toBe('🔒 Đã mã hoá');
    expect(p.hasAttribute('data-tce-hidden')).toBe(true);
    expect(p.textContent).toBe(WIRE_A);
    expect(p.nextSibling).toBe(hosts()[0]);
    expect(call).toHaveBeenCalledWith('message.decrypt', { wire: WIRE_A });
  });

  it('keeps decrypted text out of the reach of the page', async () => {
    const { reader } = setup(decrypts);
    message(`<p>${html(WIRE_A)}</p>`);
    reader.scan(document);
    await settle();
    expect(hosts()[0]!.shadowRoot).toBeNull();
    expect(document.documentElement.outerHTML).not.toContain('chào A');
  });

  it('is found when the marker and text are spread over nodes with spaces and invisible characters', async () => {
    const { reader, call } = setup(decrypts);
    const half = Math.floor(WIRE_A.length / 2);
    message(`\n   <p>\u200b${html(WIRE_A.slice(0, 5))}<span>${html(WIRE_A.slice(5, half))}</span></p>\n<p>${html(WIRE_A.slice(half))}\u00a0</p>`);
    reader.scan(document);
    await settle();
    expect(call).toHaveBeenCalledWith('message.decrypt', { wire: WIRE_A });
    expect(document.querySelectorAll('p[data-tce-hidden]')).toHaveLength(2);
    expect(hosts()).toHaveLength(1);
  });

  it.each([
    ['beside it', (own: string) => `${QUOTE('trích')}${own}`],
    ['in the same wrapper', (own: string) => `<div data-ask-copilot-content="">${QUOTE('trích')}${own}</div>`],
  ])('keeps a quoted message %s visible', async (_name, build) => {
    const { reader } = setup(decrypts);
    const { content } = message(build(`<p>${html(WIRE_A)}</p>`));
    reader.scan(document);
    await settle();
    expect(textOf(content, 'message-text')).toBe('chào A');
    expect(content.querySelector('[data-tid="quoted-reply-card"]')!.closest('[data-tce-hidden]')).toBeNull();
    expect(content.querySelector('p')!.hasAttribute('data-tce-hidden')).toBe(true);
  });

  it('handles bare text beside a quoted message', async () => {
    const { reader } = setup(decrypts);
    const { content } = message(`${QUOTE('trích')}${html(WIRE_A)}`);
    reader.scan(document);
    await settle();
    expect(content.hasAttribute('data-tce-bare')).toBe(true);
    expect(content.querySelector('[data-tce-hidden]')).toBeNull();
    expect(content.lastChild).toBe(hosts()[0]);
    reader.destroy();
    expect(content.hasAttribute('data-tce-bare')).toBe(false);
  });

  it('puts the frame on the content when there is no bubble', async () => {
    const { reader } = setup(decrypts);
    const { content, bubble } = message(`<p>${html(WIRE_A)}</p>`);
    bubble.removeAttribute('data-tid');
    reader.scan(document);
    await settle();
    expect(content.getAttribute('data-tce-frame')).toBe('ok');
    expect(bubble.hasAttribute('data-tce-frame')).toBe(false);
  });

  it('is found from a changed node inside it', async () => {
    const { reader } = setup(decrypts);
    const { content } = message(`<p><span>${html(WIRE_A)}</span></p>`);
    reader.scan(content.querySelector('span')!);
    await settle();
    expect(textOf(content, 'message-text')).toBe('chào A');
  });

  it('is not changed again by further scans', async () => {
    const { reader, call } = setup(decrypts);
    message(`<p>${html(WIRE_A)}</p>`);
    reader.scan(document);
    await settle();
    const observer = new MutationObserver(() => undefined);
    observer.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
    reader.scan(document);
    reader.scan(document);
    await Promise.resolve();
    expect(observer.takeRecords()).toEqual([]);
    expect(call).toHaveBeenCalledTimes(1);
  });
});

describe('a button of Teams in a message', () => {
  it.each([
    ['beside the text', (own: string) => `${own}<button>See more</button>`],
    ['in the same wrapper', (own: string) => `<div data-ask-copilot-content="">${own}<button>See more</button></div>`],
    ['in the paragraph', (own: string) => own.replace('</p>', '<button><span>See more</span></button></p>')],
    ['before the text', (own: string) => `<button>Translate</button>${own}`],
  ])('%s is not part of the message', async (_name, build) => {
    const { reader, call } = setup(decrypts);
    const { content } = message(build(`<p>${html(WIRE_A)}</p>`));
    reader.scan(document);
    await settle();
    expect(call.mock.calls).toEqual([['message.decrypt', { wire: WIRE_A }]]);
    expect(textOf(content, 'message-text')).toBe('chào A');
  });

  it('alone does not make a message ours', async () => {
    const { reader, call } = setup(decrypts);
    message(`<p>xem</p><button>${html(WIRE_A)}</button>`);
    reader.scan(document);
    await settle();
    expect(hosts()).toHaveLength(0);
    expect(call).not.toHaveBeenCalled();
  });
});

describe('the theme', () => {
  const themes = () => hosts().map((host) => host.getAttribute('data-theme'));

  it('is followed by all messages on screen at the next update', async () => {
    const { reader } = setup(decrypts);
    document.body.style.backgroundColor = 'rgb(255, 255, 255)';
    const first = message(`<p>${html(WIRE_A)}</p>`);
    for (let i = 0; i < 2; i++) message(`<p>${html(WIRE_B)}</p>`);
    reader.scan(document);
    await settle();
    expect(themes()).toEqual(['light', 'light', 'light']);
    document.body.style.backgroundColor = 'rgb(31, 31, 31)';
    // A message that left the page has no colours to go by.
    first.row.remove();
    reader.update({ kind: 'unknown' });
    expect(themes()).toEqual(['dark', 'dark']);
    document.body.style.backgroundColor = 'rgb(255, 255, 255)';
    reader.update({ kind: 'unknown' });
    expect(themes()).toEqual(['light', 'light']);
    document.body.removeAttribute('style');
  });

  it('is looked up for one message only while it stays the same', async () => {
    const { reader } = setup(decrypts);
    for (let i = 0; i < 20; i++) message(`<p>${html(WIRE_A)}</p>`);
    reader.scan(document);
    await settle();
    const bubbles = new Set<Element>();
    const original = window.getComputedStyle.bind(window);
    vi.spyOn(window, 'getComputedStyle').mockImplementation((element) => {
      if (element.classList.contains('bubble')) bubbles.add(element);
      return original(element);
    });
    reader.update({ kind: 'unknown' });
    expect(bubbles.size).toBe(1);
  });
});

describe('changes made by the page', () => {
  it('restores the message exactly when it is edited into a normal one', async () => {
    const { reader } = setup(decrypts);
    const { content, row } = message(`<p>${html(WIRE_A)}</p>`);
    const before = row.outerHTML;
    reader.scan(document);
    await settle();
    content.querySelector('p')!.firstChild!.nodeValue = 'đã sửa';
    reader.scan(content);
    expect(row.outerHTML).toBe(before.replace(html(WIRE_A), 'đã sửa'));
  });

  it('shows a normal message that is edited into an encrypted one', async () => {
    const { reader } = setup(decrypts);
    const { content } = message('<p>thường</p>');
    reader.scan(document);
    expect(hosts()).toHaveLength(0);
    content.querySelector('p')!.textContent = WIRE_B;
    reader.scan(content);
    await settle();
    expect(textOf(content, 'message-text')).toBe('chào B');
  });

  it('never shows a late answer in an element that was given another message', async () => {
    const answers = { [WIRE_A]: deferred<{ text: string }>(), [WIRE_B]: deferred<{ text: string }>() };
    const { reader } = setup({ 'message.decrypt': ({ wire }: { wire: string }) => answers[wire]!.promise });
    const { content, bubble } = message(`<p>${html(WIRE_A)}</p>`);
    reader.scan(document);
    content.querySelector('p')!.textContent = WIRE_B;
    reader.scan(document);
    answers[WIRE_A]!.resolve({ text: 'bí mật A' });
    await settle();
    expect(ref(content, 'message-text')).toBeNull();
    expect(bubble.getAttribute('data-tce-frame')).toBe('pending');
    answers[WIRE_B]!.resolve({ text: 'bí mật B' });
    await settle();
    expect(textOf(content, 'message-text')).toBe('bí mật B');
  });

  it('leaves a normal message alone when the answer for the earlier one comes late', async () => {
    const answer = deferred<{ text: string }>();
    const { reader } = setup({ 'message.decrypt': () => answer.promise });
    const { content, row } = message(`<p>${html(WIRE_A)}</p>`);
    reader.scan(document);
    content.querySelector('p')!.textContent = 'thường';
    reader.scan(document);
    const before = row.outerHTML;
    answer.resolve({ text: 'bí mật' });
    await settle();
    expect(row.outerHTML).toBe(before);
    expect(hosts()).toHaveLength(0);
  });

  it('puts everything back after the page rebuilt the nodes', async () => {
    const { reader, call } = setup(decrypts);
    const { content, bubble } = message(`<p>${html(WIRE_A)}</p>`);
    reader.scan(document);
    await settle();
    const p = document.createElement('p');
    p.textContent = WIRE_A;
    content.replaceChildren(p);
    bubble.removeAttribute('data-tce-frame');
    reader.scan(content);
    expect(p.hasAttribute('data-tce-hidden')).toBe(true);
    expect(p.nextSibling).toBe(hosts()[0]);
    expect(bubble.getAttribute('data-tce-frame')).toBe('ok');
    expect(textOf(content, 'message-text')).toBe('chào A');
    expect(call).toHaveBeenCalledTimes(1);
  });

  it('shows a message that scrolled out and back at once, without asking again', async () => {
    const { reader, call } = setup(decrypts);
    const first = message(`<p>${html(WIRE_A)}</p>`);
    reader.scan(document);
    await settle();
    first.row.remove();
    const again = message(`<p>${html(WIRE_A)}</p>`);
    reader.scan(again.row);
    expect(textOf(again.content, 'message-text')).toBe('chào A');
    expect(call).toHaveBeenCalledTimes(1);
  });

  it('asks once for many messages with the same wire', async () => {
    const { reader, call } = setup(decrypts);
    for (let i = 0; i < 20; i++) message(`<p>${html(WIRE_A)}</p>`);
    reader.scan(document);
    await settle();
    expect(call).toHaveBeenCalledTimes(1);
    expect(document.querySelectorAll('[data-tce-frame="ok"]')).toHaveLength(20);
  });

  it('takes everything back on destroy and stays quiet afterwards', async () => {
    const { reader, settings } = setup(decrypts);
    const { row } = message(`<p>${html(WIRE_A)}</p>`);
    const before = row.outerHTML;
    reader.scan(document);
    await settle();
    reader.destroy();
    reader.scan(document);
    expect(row.outerHTML).toBe(before);
    expect(settings.listeners.size).toBe(0);
  });
});

describe('failures', () => {
  const failing = (code: 'NOT_FOR_ME' | 'INTERNAL' | 'NO_IDENTITY') => {
    const state = { fail: true };
    const handler = () => {
      if (state.fail) throw new AppError(code);
      return { text: 'đọc được rồi' };
    };
    return { state, handlers: { 'message.decrypt': handler } };
  };

  it('says why and shows the raw text on request', async () => {
    const { reader } = setup(failing('NOT_FOR_ME').handlers);
    const { bubble, content } = message(`<p>${html(WIRE_A)}</p>`);
    reader.scan(document);
    await settle();
    expect(bubble.getAttribute('data-tce-frame')).toBe('error');
    expect(textOf(content, 'label')).toBe('🔒 Không giải mã được');
    expect(textOf(content, 'message-error')).toBe(describeError('NOT_FOR_ME'));
    const cipher = ref(content, 'cipher-text')!;
    expect(cipher.hidden).toBe(true);
    ref(content, 'show-cipher')!.click();
    expect(cipher.hidden).toBe(false);
    expect(cipher.textContent).toBe(WIRE_A);
    reader.retry();
    await settle();
    expect(ref(content, 'cipher-text')!.hidden).toBe(false);
    ref(content, 'show-cipher')!.click();
    expect(cipher.hidden).toBe(true);
  });

  it('says that the height is about to change before the raw text opens or closes', () => {
    const states: unknown[] = [];
    const view = failureView('nhãn', 'CORRUPT', WIRE_A, () => states.push(cipher.hidden));
    const cipher = view.querySelector<HTMLElement>('[data-ref="cipher-text"]')!;
    const toggle = view.querySelector<HTMLElement>('[data-ref="show-cipher"]')!;
    toggle.click();
    toggle.click();
    expect(states).toEqual([true, false]);
  });

  it('says that an unknown format has no readable code, without asking the background', async () => {
    const { reader, call } = setup({});
    const { content, bubble } = message(`<p>${html(MARKER)}Z9abc</p>`);
    reader.scan(document);
    reader.retry();
    await settle();
    expect(textOf(content, 'message-error')).toBe(describeError('NO_CODE'));
    expect(bubble.getAttribute('data-tce-frame')).toBe('error');
    expect(call).not.toHaveBeenCalled();
  });

  it('does not ask again on every scan, but does on retry()', async () => {
    const { state, handlers } = failing('NOT_FOR_ME');
    const { reader, call } = setup(handlers);
    const { content, bubble } = message(`<p>${html(WIRE_A)}</p>`);
    reader.scan(document);
    await settle();
    reader.scan(document);
    await settle();
    expect(call).toHaveBeenCalledTimes(1);
    state.fail = false;
    reader.retry();
    await settle();
    expect(textOf(content, 'message-text')).toBe('đọc được rồi');
    expect(bubble.getAttribute('data-tce-frame')).toBe('ok');
  });

  it('tries again when the user gets a new identity, not on other settings changes', async () => {
    const { state, handlers } = failing('NO_IDENTITY');
    const { reader, call, settings } = setup(handlers);
    const { content } = message(`<p>${html(WIRE_A)}</p>`);
    reader.scan(document);
    await settle();
    settings.notify();
    await settle();
    expect(call).toHaveBeenCalledTimes(1);
    state.fail = false;
    settings.setIdentity('ee'.repeat(32));
    settings.notify();
    await settle();
    expect(textOf(content, 'message-text')).toBe('đọc được rồi');
  });

  it('asks again when a request that was running during the key change fails', async () => {
    const first = deferred<{ text: string }>();
    let calls = 0;
    const { reader } = setup({ 'message.decrypt': () => (++calls === 1 ? first.promise : { text: 'đọc được rồi' }) });
    const { content } = message(`<p>${html(WIRE_A)}</p>`);
    reader.scan(document);
    reader.retry();
    first.reject(new AppError('NO_IDENTITY'));
    await settle();
    expect(textOf(content, 'message-text')).toBe('đọc được rồi');
  });

  it('does not remember a passing failure for the next time the message appears', async () => {
    const { state, handlers } = failing('INTERNAL');
    const { reader } = setup(handlers);
    message(`<p>${html(WIRE_A)}</p>`).row.id = 'first';
    reader.scan(document);
    await settle();
    document.getElementById('first')!.remove();
    state.fail = false;
    const again = message(`<p>${html(WIRE_A)}</p>`);
    reader.scan(document);
    await settle();
    expect(textOf(again.content, 'message-text')).toBe('đọc được rồi');
  });
});

describe('hostile text', () => {
  it('stays text', async () => {
    const text = '<img src=x onerror="alert(1)"> <script>alert(2)</script> javascript:alert(3) data:text/html,x';
    const { reader } = setup({ 'message.decrypt': () => ({ text }) });
    const { content } = message(`<p>${html(WIRE_A)}</p>`);
    reader.scan(document);
    await settle();
    const shown = ref(content, 'message-text')!;
    expect(shown.textContent).toBe(text);
    expect(shown.childElementCount).toBe(0);
  });
});
