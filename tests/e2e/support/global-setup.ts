import { copyFileSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import * as esbuild from 'esbuild';
import { ARTIFACTS, MOCK } from './paths';

/** Bundles the stand-in for Teams once for all test files. */
export default async function setup(): Promise<void> {
  rmSync(ARTIFACTS, { recursive: true, force: true });
  mkdirSync(ARTIFACTS, { recursive: true });
  await esbuild.build({
    entryPoints: [join(MOCK, 'index.tsx')],
    outfile: join(ARTIFACTS, 'mock.js'),
    bundle: true,
    format: 'iife',
    target: 'chrome120',
    jsx: 'automatic',
    // React's development build reports DOM it no longer recognises, which is what the tests look for.
    define: { 'process.env.NODE_ENV': '"development"' },
    legalComments: 'none',
    logLevel: 'error',
  });
  copyFileSync(join(MOCK, 'index.html'), join(ARTIFACTS, 'index.html'));
}
