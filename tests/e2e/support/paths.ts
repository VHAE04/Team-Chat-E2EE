import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
export const MOCK = join(ROOT, 'tests/e2e/mock');
export const ARTIFACTS = join(ROOT, 'tests/e2e/.artifacts');
export const DIST = process.env.TCE_DIST ? resolve(process.env.TCE_DIST) : join(ROOT, 'dist');

/** The page that decrypts without the extension, opened from the disk. */
export const DECRYPT_PAGE = join(DIST, 'giai-ma.html');

/** CHROMIUM_PATH, or the newest Chromium that Playwright has downloaded. */
export function chromiumPath(): string {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH;
  const cache = process.env.PLAYWRIGHT_BROWSERS_PATH ?? join(homedir(), '.cache/ms-playwright');
  const builds = existsSync(cache) ? readdirSync(cache) : [];
  const newest = builds
    .flatMap((name) => /^chromium-(\d+)$/.exec(name)?.[1] ?? [])
    .sort((a, b) => Number(b) - Number(a))
    .map((build) => join(cache, `chromium-${build}`, 'chrome-linux64/chrome'))
    .find((path) => existsSync(path));
  if (!newest) throw new Error('No Chromium found. Set CHROMIUM_PATH to a Chromium or Chrome for Testing binary.');
  return newest;
}
