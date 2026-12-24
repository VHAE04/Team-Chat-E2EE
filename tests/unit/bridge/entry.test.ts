// @vitest-environment jsdom
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { BRIDGE_REQUEST, BRIDGE_RESPONSE } from '../../../src/shared/bridge';

/** Every element name that src/content uses for something of ours, read from the source. */
function ownNames(): string[] {
  const folder = join(process.cwd(), 'src/content');
  const files = readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter((name) => name.endsWith('.ts'));
  const code = files.map((name) => readFileSync(join(folder, name), 'utf8')).join('\n');
  const names = [...code.matchAll(/(?:createHost\(|HOST_TAG = )'(tce-[a-z-]+)'/g)].map((match) => match[1] ?? '');
  return [...new Set(names)].sort();
}

beforeAll(async () => {
  await import('../../../src/bridge/index');
});

describe('bridge.js', () => {
  it('knows all names of our elements', () => {
    expect(ownNames()).toEqual(['tce-bar', 'tce-message', 'tce-toast']);
  });

  it.each(ownNames())('keeps %s from a script of the page', (name) => {
    expect(() => customElements.define(name, class extends HTMLElement {})).toThrow();
    const claimed = customElements.get(name) as unknown as { disabledFeatures?: string[] };
    expect(claimed.disabledFeatures).toEqual(['internals']);
  });

  it('answers requests', () => {
    const answers: string[] = [];
    document.addEventListener(BRIDGE_RESPONSE, (event) => answers.push((event as CustomEvent<string>).detail));
    document.dispatchEvent(new CustomEvent(BRIDGE_REQUEST, { detail: JSON.stringify({ id: 'r1', op: 'probe', target: 'none' }) }));
    expect(answers.map((answer) => JSON.parse(answer) as unknown)).toEqual([{ id: 'r1', ok: false, reason: 'no-target' }]);
  });
});
