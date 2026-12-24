/** What the build writes: the files the manifest names, and the page that has to work on its own. */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { TEAMS_ORIGINS } from '../../../src/shared/constants';

interface Manifest {
  version: string;
  permissions: string[];
  host_permissions: string[];
  background: { service_worker: string };
  action: { default_popup: string };
  options_ui: { page: string };
  icons: Record<string, string>;
  content_scripts: { matches: string[]; js: string[]; css?: string[]; world?: string; run_at: string }[];
}

let dist: string;
let manifest: Manifest;
const read = (name: string): string => readFileSync(join(dist, name), 'utf8');

beforeAll(() => {
  dist = mkdtempSync(join(tmpdir(), 'tce-build-'));
  execFileSync(process.execPath, ['config/build.mjs'], { env: { ...process.env, TCE_DIST: dist }, stdio: 'pipe' });
  manifest = JSON.parse(read('manifest.json')) as Manifest;
}, 60_000);
afterAll(() => rmSync(dist, { recursive: true, force: true }));

it('writes every file that the manifest and the pages name', () => {
  const named = [
    manifest.background.service_worker,
    manifest.action.default_popup,
    manifest.options_ui.page,
    ...Object.values(manifest.icons),
    ...manifest.content_scripts.flatMap(({ js, css = [] }) => [...js, ...css]),
  ];
  for (const page of ['options.html', 'popup.html']) {
    named.push(...[...read(page).matchAll(/(?:src|href)="(?!https:)([^"#]+)"/g)].map((match) => match[1] ?? ''));
  }
  expect(named).toContain('giai-ma.html');
  for (const name of named) expect(existsSync(join(dist, name)), name).toBe(true);
});

it('runs on both kinds of Teams and asks for no more than that', () => {
  const pages = TEAMS_ORIGINS.map((origin) => `${origin}/*`);
  expect(manifest.host_permissions).toEqual(pages);
  for (const script of manifest.content_scripts) expect(script.matches).toEqual(pages);
  expect(manifest.permissions).toEqual(['storage']);
  expect(manifest.version).toBe((JSON.parse(readFileSync('package.json', 'utf8')) as Manifest).version);
});

it('puts everything the stand-alone page needs into one file', () => {
  const html = read('giai-ma.html');
  expect(html).not.toMatch(/<link|<script[^>]+src|@import|url\(|https?:\/\/\w/);
  const [, policy = ''] = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html) ?? [];
  const hashOf = (tag: string): string => {
    const code = [...html.matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'g'))].map((match) => match[1] ?? '');
    expect(code).toHaveLength(1);
    return createHash('sha256').update(code[0] ?? '', 'utf8').digest('base64');
  };
  expect(policy.split('; ')).toEqual([
    "default-src 'none'",
    `script-src 'sha256-${hashOf('script')}'`,
    `style-src 'sha256-${hashOf('style')}'`,
    "connect-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ]);
  // The policy is only in force for what comes after it.
  expect(html.indexOf('Content-Security-Policy')).toBeLessThan(html.indexOf('<style>'));
});

it('takes no path, key or file of the computer it was built on along', () => {
  const files = readdirSync(dist, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile());
  expect(files.map((entry) => entry.name).filter((name) => !/\.(?:js|css|html|json|png|svg)$/.test(name))).toEqual([]);
  for (const entry of files.filter(({ name }) => !name.endsWith('.png'))) {
    const text = readFileSync(join(entry.parentPath, entry.name), 'utf8');
    expect(text.includes(process.cwd()), entry.name).toBe(false);
    expect(text, entry.name).not.toMatch(/PRIVATE KEY-----\\n[A-Za-z0-9+/]{20}|PRIVATE KEY-----\n[A-Za-z0-9+/]{20}|sourceMappingURL/);
  }
});
