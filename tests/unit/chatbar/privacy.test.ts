// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { A, ready, setup } from './harness';

describe('features of the browser that send text to a server', () => {
  it('are off for what the user types and reads', () => {
    const t = setup();
    t.save(A, true);
    t.bar.sync(t.makeComposer(), ready(A));
    const attributes = ['spellcheck', 'writingsuggestions', 'autocomplete'];
    expect(attributes.map((name) => t.input().getAttribute(name))).toEqual(['false', 'false', 'off']);
    expect(t.root.host.getAttribute('translate')).toBe('no');
  });
});
