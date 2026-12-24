// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createHost, h } from '../../../src/content/ui/dom';
import { encryptedWire } from '../../../src/shared/wire';
import type { FakeEditor } from '../bridge/fake-editor';
import { ANN, BOB, buildFooter, WIRE } from './fixture';
import {
  after, allow, asText, attachFile, chat, clicks, clock, deadBridge, editor, failure, freezeEditor, makeSender, openBob, pastes,
  replaceBox, sender, useStage, world,
} from './sender-stage';

const DRAFT = '<p>nháp &lt;của&gt; tôi</p><p>dòng hai</p>';
const SECOND = encryptedWire('QUJDREVGMg==');

useStage();

describe('a send that works', () => {
  it('writes the wire, clicks once through the guard and leaves the box empty', async () => {
    await sender.send(ANN, WIRE);
    expect(clicks).toEqual([WIRE]);
    expect(allow).toHaveBeenCalledTimes(1);
    expect(editor.getData()).toBe('');
  });

  it('puts the draft of the user back afterwards', async () => {
    editor.setData(DRAFT);
    await sender.send(ANN, WIRE);
    expect(clicks).toEqual([WIRE]);
    expect(editor.getData()).toBe(DRAFT);
  });

  it('knows the message is out when another chat is opened right after the click', async () => {
    editor.setData('<p>draft</p>');
    world.onSend = () => {
      editor.setData('');
      after(1, openBob);
    };
    await sender.send(ANN, WIRE);
    expect(clicks).toEqual([WIRE]);
  });

  it('waits for Teams to empty the box instead of clicking again', async () => {
    world.onSend = () => after(1_200, () => editor.setData(''));
    await sender.send(ANN, WIRE);
    expect(clicks).toHaveLength(1);
  });

  it('clicks again when Teams ignores the first click', async () => {
    world.onSend = () => {
      if (clicks.length > 1) editor.setData('');
    };
    await sender.send(ANN, WIRE);
    expect(clicks).toEqual([WIRE, WIRE]);
    expect(clock).toBeGreaterThanOrEqual(1_500);
  });

  it('waits for a send button that is missing or disabled', async () => {
    chat.button.disabled = true;
    after(400, () => {
      chat.button.disabled = false;
      chat.button.remove();
    });
    after(800, () => chat.footer.append(chat.button));
    await sender.send(ANN, WIRE);
    expect(clicks).toEqual([WIRE]);
    expect(clock).toBeGreaterThanOrEqual(800);
  });

  it('follows a box that Teams replaces after sending, and gives the new one the draft', async () => {
    editor.setData('<p>draft</p>');
    let next: FakeEditor | undefined;
    world.onSend = () => void (next = replaceBox());
    await sender.send(ANN, WIRE);
    expect(clicks).toEqual([WIRE]);
    expect(next?.getData()).toBe('<p>draft</p>');
  });

  it('sends two messages one after the other', async () => {
    editor.setData('<p>draft</p>');
    world.onSend = () => after(500, () => editor.setData(''));
    await Promise.all([sender.send(ANN, WIRE), sender.send(ANN, SECOND)]);
    expect(clicks).toEqual([WIRE, SECOND]);
    expect(editor.getData()).toBe('<p>draft</p>');
  });

  it('goes on after a send that failed', async () => {
    const [first, second] = await Promise.all([failure(sender.send(BOB, WIRE)), failure(sender.send(ANN, WIRE))]);
    expect([first, second]).toEqual(['WRONG_CHAT', 'sent']);
  });
});

describe('refusing before anything is written', () => {
  afterEach(() => {
    expect(clicks).toEqual([]);
    expect(editor.getData()).toBe('<p>draft</p>');
  });
  beforeEach(() => editor.setData('<p>draft</p>'));

  it('without a box', async () => {
    chat.area.style.display = 'none';
    expect(await failure(sender.send(ANN, WIRE))).toBe('COMPOSER_NOT_FOUND');
  });

  it('in another chat', async () => {
    expect(await failure(sender.send(BOB, WIRE))).toBe('WRONG_CHAT');
  });

  it('while the page names two chats', async () => {
    chat.tab.setAttribute('value', BOB);
    expect(await failure(sender.send(ANN, WIRE))).toBe('WRONG_CHAT');
  });

  it('with a file attached', async () => {
    attachFile();
    expect(await failure(sender.send(ANN, WIRE))).toBe('ATTACHMENT');
  });

  it.each(['', 'plain text', 'E1{QUJDREVG}'])('when the text to send is not one of our messages: "%s"', async (text) => {
    expect(await failure(sender.send(ANN, text))).toBe('INTERNAL');
  });
});

describe('failing between the write and the click', () => {
  beforeEach(() => editor.setData('<p>draft</p>'));

  it('does not click when the chat changes, and gives the other chat neither wire nor draft', async () => {
    after(50, openBob);
    expect(await failure(sender.send(ANN, WIRE))).toBe('WRONG_CHAT');
    expect(clicks).toEqual([]);
    expect(editor.getData()).toBe('');
  });

  it('leaves the draft of the other chat alone', async () => {
    after(50, () => {
      openBob();
      editor.setData('<p>for Bob</p>');
    });
    expect(await failure(sender.send(ANN, WIRE))).toBe('WRONG_CHAT');
    expect(editor.getData()).toBe('<p>for Bob</p>');
  });

  it('cleans the hidden box of the old chat and gives it its draft back', async () => {
    const other = buildFooter(BOB);
    after(50, () => {
      chat.area.style.display = 'none';
      chat.header.id = `chat-header-${BOB}`;
      chat.tab.setAttribute('value', BOB);
      document.body.append(other.footer);
    });
    expect(await failure(sender.send(ANN, WIRE))).toBe('WRONG_CHAT');
    expect(clicks).toEqual([]);
    expect(editor.getData()).toBe('<p>draft</p>');
    expect(other.editor.textContent).toBe('');
  });

  it('does not click while the page names two chats', async () => {
    after(50, () => chat.tab.setAttribute('value', BOB));
    expect(await failure(sender.send(ANN, WIRE))).toBe('WRONG_CHAT');
    expect(clicks).toEqual([]);
    expect(editor.getData()).not.toContain('E1{');
  });

  it('does not click when a file appears late', async () => {
    after(50, attachFile);
    expect(await failure(sender.send(ANN, WIRE))).toBe('ATTACHMENT');
    expect(clicks).toEqual([]);
    expect(editor.getData()).toBe('<p>draft</p>');
  });

  it.each([
    ['its old content', '<p>draft</p>', '<p>draft</p>'],
    ['nothing', '', '<p>draft</p>'],
    ['a wire with text added', `${asText(WIRE)}<p>oops</p>`, '<p>draft</p>'],
    ['another wire', asText(WIRE).replace('QUJD', 'QUJE'), '<p>draft</p>'],
    ['other text', '<p>typed meanwhile</p>', '<p>typed meanwhile</p>'],
  ])('does not click when the box goes back to %s', async (_name, content, expected) => {
    after(50, () => editor.setData(content));
    expect(await failure(sender.send(ANN, WIRE))).toBe('COMPOSER_WRITE_FAILED');
    expect(clicks).toEqual([]);
    expect(editor.getData()).toBe(expected);
  });
});

describe('failing at the click', () => {
  beforeEach(() => editor.setData('<p>draft</p>'));

  it('gives up after six clicks when the box never empties, and puts the draft back', async () => {
    world.onSend = () => undefined;
    expect(await failure(sender.send(ANN, WIRE))).toBe('SEND_FAILED');
    expect(clicks).toEqual(Array(6).fill(WIRE));
    expect(clock).toBeLessThanOrEqual(10_500);
    expect(editor.getData()).toBe('<p>draft</p>');
  });

  it('gives up when the send button stays disabled', async () => {
    chat.button.disabled = true;
    expect(await failure(sender.send(ANN, WIRE))).toBe('SEND_FAILED');
    expect(allow).not.toHaveBeenCalled();
    expect(editor.getData()).toBe('<p>draft</p>');
  });

  it('checks everything again before the second click', async () => {
    world.onSend = () => after(300, attachFile);
    expect(await failure(sender.send(ANN, WIRE))).toBe('ATTACHMENT');
    expect(clicks).toHaveLength(1);
    expect(editor.getData()).toBe('<p>draft</p>');
  });

  it('does not know whether the message is out when the chat changes with the text still in the box', async () => {
    world.onSend = () => after(300, openBob);
    expect(await failure(sender.send(ANN, WIRE))).toBe('MAYBE_SENT');
    expect(clicks).toHaveLength(1);
    expect(editor.getData()).toBe('');
  });

  it('does not claim that nothing was sent when other text took the place of ours after the click', async () => {
    world.onSend = () => after(50, () => editor.setData('<p>a quote for the next message</p>'));
    expect(await failure(sender.send(ANN, WIRE))).toBe('MAYBE_SENT');
    expect(clicks).toHaveLength(1);
    expect(editor.getData()).toBe('<p>a quote for the next message</p>');
  });

  it('knows that nothing was sent when something was added to our text', async () => {
    world.onSend = () => after(300, () => editor.setData(`<p>quote</p>${editor.getData()}`));
    expect(await failure(sender.send(ANN, WIRE))).toBe('SEND_FAILED');
    expect(clicks).toHaveLength(1);
    expect(editor.getData()).not.toContain('E1{');
  });

  it('does not know it either while the page names two chats, and does not click again', async () => {
    world.onSend = () => after(300, () => chat.tab.setAttribute('value', BOB));
    expect(await failure(sender.send(ANN, WIRE))).toBe('MAYBE_SENT');
    expect(clicks).toHaveLength(1);
  });

  it('does not take the empty box of the next chat for a sign that the message is out', async () => {
    world.onSend = () => after(50, () => {
      openBob();
      editor.setData('');
    });
    expect(await failure(sender.send(ANN, WIRE))).toBe('MAYBE_SENT');
    expect(clicks).toHaveLength(1);
  });

  it('reports a guard that throws as a failed send', async () => {
    allow.mockImplementationOnce(() => { throw new Error('boom'); });
    expect(await failure(sender.send(ANN, WIRE))).toBe('SEND_FAILED');
    expect(editor.getData()).toBe('<p>draft</p>');
  });
});

describe('without the editor API', () => {
  beforeEach(() => editor.setData('<p>draft</p>'));

  it('pastes instead, lifts inert only for that moment and gives the focus back', async () => {
    const { host, root } = createHost('tce-bar', '');
    const input = h('textarea');
    root.append(input);
    document.body.append(host);
    input.focus();
    chat.footer.setAttribute('inert', '');
    const inertAtPaste: boolean[] = [];
    chat.editor.addEventListener('paste', () => void inertAtPaste.push(chat.footer.hasAttribute('inert')));
    await makeSender(deadBridge()).send(ANN, WIRE);
    expect(clicks).toEqual([WIRE]);
    expect(editor.getData()).toBe('<p>draft</p>');
    // The message, and the draft afterwards.
    expect(inertAtPaste).toEqual([false, false]);
    expect(chat.footer.hasAttribute('inert')).toBe(true);
    expect(root.activeElement).toBe(input);
  });

  it.each([true, false])('accepts a paste that is handled a little later, code block %s', async (wanted) => {
    world.codeBlock = wanted;
    world.paste = { delay: 200 };
    await makeSender(deadBridge()).send(ANN, WIRE);
    expect(clicks).toEqual([WIRE]);
  });

  it('pastes plain text when the editor undoes the write of the bridge', async () => {
    world.codeBlock = false;
    freezeEditor();
    await sender.send(ANN, WIRE);
    expect(clicks).toEqual([WIRE]);
    expect(pastes.map(({ kind }) => kind)).toEqual(['text']);
  });

  it('sends nothing and keeps the draft when the paste is ignored too', async () => {
    world.paste = null;
    chat.footer.setAttribute('inert', '');
    expect(await failure(makeSender(deadBridge()).send(ANN, WIRE))).toBe('COMPOSER_WRITE_FAILED');
    expect(clicks).toEqual([]);
    expect(editor.getData()).toBe('<p>draft</p>');
    expect(chat.footer.hasAttribute('inert')).toBe(true);
  });

  it('does not trust a bridge that only says it wrote the text', async () => {
    world.paste = null;
    expect(await failure(makeSender({ ...deadBridge(), stash: () => true, write: () => true }).send(ANN, WIRE))).toBe('COMPOSER_WRITE_FAILED');
    expect(clicks).toEqual([]);
  });

  it('says so when the chat changes during a slow paste', async () => {
    world.paste = { delay: 200 };
    after(100, () => chat.tab.setAttribute('value', BOB));
    expect(await failure(makeSender(deadBridge()).send(ANN, WIRE))).toBe('WRONG_CHAT');
    expect(clicks).toEqual([]);
  });
});
