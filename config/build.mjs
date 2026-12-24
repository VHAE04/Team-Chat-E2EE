// Bundles the extension into dist/, ready for "Load unpacked".
//   node config/build.mjs           one build
//   node config/build.mjs --watch   rebuild on change
//   node config/build.mjs --zip     also writes release/teams-chat-encrypt-v<version>.zip and release/giai-ma.html
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const src = (path) => join(root, 'src', path);
const dist = process.env.TCE_DIST ? resolve(process.env.TCE_DIST) : join(root, 'dist');

const STATIC_FILES = [
  ['manifest.json', 'manifest.json'],
  ['icons', 'icons'],
  ['content/content.css', 'content.css'],
  ['ui/options/index.html', 'options.html'],
  ['ui/options/style.css', 'options.css'],
  ['ui/popup/index.html', 'popup.html'],
  ['ui/popup/style.css', 'popup.css'],
];

function copyStatic() {
  for (const [from, to] of STATIC_FILES) {
    if (!existsSync(src(from))) throw new Error(`Missing source file: src/${from}`);
    cpSync(src(from), join(dist, to), { recursive: true });
  }
}

/** @type {esbuild.BuildOptions} */
const options = {
  entryPoints: {
    background: src('background/index.ts'),
    content: src('content/index.ts'),
    bridge: src('bridge/index.ts'),
    options: src('ui/options/index.ts'),
    popup: src('ui/popup/index.ts'),
  },
  outdir: dist,
  bundle: true,
  // Content scripts and the bridge are classic scripts; an IIFE keeps their names out of the page.
  format: 'iife',
  target: 'chrome120',
  charset: 'utf8',
  legalComments: 'none',
  logLevel: 'warning',
  plugins: [{ name: 'static-files', setup: (build) => build.onEnd((result) => void (result.errors.length || copyStatic())) }],
};

const STANDALONE = 'giai-ma.html';

/** The element with `code` in it, and the hash that allows exactly this code in the policy. */
function inline(tag, code) {
  // The HTML parser would end the element early, or change the text, so that the hash no longer fits.
  // esbuild already writes "</script" and "</style" in strings another way.
  const unsafe = /<\/(?:script|style)|<!--|<script|[\r\0]/i.exec(code);
  if (unsafe) throw new Error(`${STANDALONE}: ${JSON.stringify(unsafe[0])} cannot stand inside <${tag}>`);
  const hash = createHash('sha256').update(code, 'utf8').digest('base64');
  return { element: `<${tag}>${code}</${tag}>`, source: `'sha256-${hash}'` };
}

function replaceOnce(html, from, to) {
  const parts = html.split(from);
  if (parts.length !== 2) throw new Error(`${STANDALONE}: expected exactly one ${from}`);
  return parts.join(to);
}

/** One file that needs no other. Its policy leaves it no way to load or to request anything. */
function writeStandalone({ outputFiles }) {
  const output = (extension) => outputFiles.find(({ path }) => path.endsWith(extension)).text;
  const script = inline('script', output('.js'));
  const style = inline('style', output('.css'));
  const policy = [
    "default-src 'none'",
    `script-src ${script.source}`,
    `style-src ${style.source}`,
    "connect-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
  let html = readFileSync(src('ui/decrypt/index.html'), 'utf8').replace(/\s*<!--[\s\S]*?-->/g, '');
  html = replaceOnce(
    html,
    '<link rel="stylesheet" href="decrypt.css" />',
    `<meta http-equiv="Content-Security-Policy" content="${policy}" />\n    ${style.element}`,
  );
  html = replaceOnce(html, '<script src="decrypt.js"></script>', script.element);
  writeFileSync(join(dist, STANDALONE), html);
}

/** @type {esbuild.BuildOptions} */
const standalone = {
  entryPoints: { decrypt: src('ui/decrypt/index.ts'), 'decrypt-style': src('ui/decrypt/style.css') },
  outdir: dist,
  write: false,
  bundle: true,
  minify: true,
  format: 'iife',
  // It opens wherever there is no extension, so also in other and older browsers.
  target: ['chrome109', 'edge109', 'firefox115', 'safari16'],
  charset: 'utf8',
  legalComments: 'none',
  logLevel: 'warning',
  plugins: [{ name: 'standalone', setup: (build) => build.onEnd((result) => void (result.errors.length || writeStandalone(result))) }],
};

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });

if (process.argv.includes('--watch')) {
  for (const each of [options, standalone]) await (await esbuild.context(each)).watch();
  console.log(`Watching. Output: ${dist}`);
} else {
  await Promise.all([options, standalone].map((each) => esbuild.build(each)));
  console.log(`Built ${dist}`);
}

if (process.argv.includes('--zip')) {
  const { version } = JSON.parse(readFileSync(src('manifest.json'), 'utf8'));
  const release = join(root, 'release');
  const zip = join(release, `teams-chat-encrypt-v${version}.zip`);
  mkdirSync(release, { recursive: true });
  rmSync(zip, { force: true });
  execFileSync('zip', ['-qr', zip, '.'], { cwd: dist });
  cpSync(join(dist, STANDALONE), join(release, STANDALONE));
  console.log(`Packed ${zip} and ${join(release, STANDALONE)}`);
}
