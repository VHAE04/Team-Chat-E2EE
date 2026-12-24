import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TEAMS_ORIGINS } from '../../../src/shared/constants';

const manifest = JSON.parse(readFileSync(join(process.cwd(), 'src/manifest.json'), 'utf8')) as {
  permissions: string[];
  host_permissions: string[];
  content_scripts: { matches: string[]; js: string[]; world?: string; all_frames?: boolean }[];
};

describe('the pages of Teams', () => {
  const patterns = TEAMS_ORIGINS.map((origin) => `${origin}/*`);

  it('are Teams for work and Teams for personal accounts', () => {
    expect(TEAMS_ORIGINS).toEqual(['https://teams.cloud.microsoft', 'https://teams.live.com']);
    for (const origin of TEAMS_ORIGINS) expect(new URL(origin).origin).toBe(origin);
  });

  it('are exactly what the manifest asks for', () => {
    expect(manifest.host_permissions).toEqual(patterns);
    expect(manifest.permissions).toEqual(['storage']);
  });

  it('get both scripts, in the top frame only', () => {
    expect(manifest.content_scripts.map(({ js, world }) => [js, world])).toEqual([
      [['bridge.js'], 'MAIN'],
      [['content.js'], undefined],
    ]);
    for (const script of manifest.content_scripts) {
      expect(script.matches).toEqual(patterns);
      expect(script.all_frames ?? false).toBe(false);
    }
  });
});
