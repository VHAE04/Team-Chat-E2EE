// @vitest-environment jsdom
/** How the encrypted text gets into a code block of Teams' box, and what happens where that fails. */
import { beforeEach, describe, expect, it } from 'vitest';
import { h } from '../../../src/content/ui/dom';
import { encryptedWire } from '../../../src/shared/wire';
import { ANN, WIRE } from './fixture';
import {
  asCode, asText, chat, clicks, deadBridge, editor, forgetTimers, makeSender, pastes, replaceBox, sender, sent, useStage, world,
} from './sender-stage';

const DRAFT = '<p>nháp &lt;của&gt; tôi</p><p>dòng hai</p>';
const SECOND = encryptedWire('QUJDREVGMg==');

/** Where the user goes on writing meanwhile, and how often it has lost the focus. */
let input: HTMLElement;
let blurs: number;

useStage();
beforeEach(() => {
  editor.setData(DRAFT);
  input = document.body.appendChild(h('textarea'));
  input.focus();
  blurs = 0;
  input.addEventListener('blur', () => void blurs++);
});

describe('an editor that knows code blocks', () => {
  it('gets one paste for each message and leaves the focus alone', async () => {
    await sender.send(ANN, WIRE);
    await sender.send(ANN, SECOND);
    expect(clicks).toEqual([WIRE, SECOND]);
    expect(sent).toEqual([asCode(WIRE), asCode(SECOND)]);
    expect(pastes).toEqual([{ kind: 'html', focused: false }, { kind: 'html', focused: false }]);
    expect(blurs).toBe(0);
    expect(editor.getData()).toBe(DRAFT);
  });

  it('gets plain text while the user does not want the code block', async () => {
    world.codeBlock = false;
    await sender.send(ANN, WIRE);
    expect(sent).toEqual([asText(WIRE)]);
    expect(pastes).toEqual([]);
    world.codeBlock = true;
    await sender.send(ANN, WIRE);
    expect(sent[1]).toBe(asCode(WIRE));
  });

  it('gets the focus where it needs that, and the user gets it back', async () => {
    world.paste = { needsFocus: true };
    chat.footer.setAttribute('inert', '');
    await sender.send(ANN, WIRE);
    expect(sent).toEqual([asCode(WIRE)]);
    expect(pastes.map(({ focused }) => focused)).toEqual([false, true]);
    expect(document.activeElement).toBe(input);
    expect(chat.footer.hasAttribute('inert')).toBe(true);
    expect(editor.getData()).toBe(DRAFT);
  });

  it('is waited for when it is slow', async () => {
    world.paste = { delay: 250 };
    await sender.send(ANN, WIRE);
    expect(sent).toEqual([asCode(WIRE)]);
    expect(pastes).toHaveLength(1);
  });

  it('gets the message in place of a draft that its API could not take out', async () => {
    await makeSender(deadBridge()).send(ANN, WIRE);
    expect(sent).toEqual([asCode(WIRE)]);
    // At the caret the message would have been added to the draft.
    expect(pastes[0]?.focused).toBe(true);
  });
});

describe('a message that did not become a code block', () => {
  it('goes out as plain text, and an editor that knows no code blocks is not asked again', async () => {
    world.paste = { code: false };
    for (const wire of [WIRE, SECOND, WIRE]) await sender.send(ANN, wire);
    expect(sent).toEqual([asText(WIRE), asText(SECOND), asText(WIRE)]);
    expect(pastes).toEqual([{ kind: 'html', focused: false }]);
    expect(blurs).toBe(0);
    expect(editor.getData()).toBe(DRAFT);
  });

  it('leads to one more try with the next message when the paste came to nothing, but not to one for ever', async () => {
    world.paste = null;
    for (let i = 0; i < 4; i++) await sender.send(ANN, WIRE);
    expect(sent).toEqual(Array(4).fill(asText(WIRE)));
    // Two messages, each at the caret and with the focus.
    expect(pastes).toHaveLength(4);
    expect(editor.getData()).toBe(DRAFT);
  });

  it('changes nothing for those after it once the editor is quick again', async () => {
    for (const delay of [5_000, 0, 5_000, 0, 5_000, 0]) {
      world.paste = { delay };
      await sender.send(ANN, WIRE);
      forgetTimers();
    }
    const [slow, quick] = [asText(WIRE), asCode(WIRE)];
    expect(sent).toEqual([slow, quick, slow, quick, slow, quick]);
  });

  it('says nothing about the next box of Teams', async () => {
    world.paste = { code: false };
    await sender.send(ANN, WIRE);
    const next = replaceBox();
    world.onSend = () => next.setData('');
    world.paste = {};
    await sender.send(ANN, WIRE);
    expect(sent).toEqual([asText(WIRE), asCode(WIRE)]);
  });
});
