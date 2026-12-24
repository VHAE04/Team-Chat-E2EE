// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { TEAMS_ORIGINS } from '../../../src/shared/constants';
import { describeError } from '../../../src/shared/errors';
import { parsePage, readPage } from './support';

const OPTIONS_REFS = [
  'identity-empty', 'identity-fingerprint', 'bits', 'generate', 'private-pem', 'public-pem', 'private-file',
  'public-file', 'import', 'copy-public', 'download-public', 'download-private', 'old-keys', 'conversation-list', 'status',
  'cipher-input', 'decrypt', 'decrypt-error', 'decrypt-output', 'code-block', 'download-page',
];
const POPUP_REFS = ['popup-identity', 'popup-open-options', 'popup-open-teams', 'popup-open-teams-live', 'conversation-list'];
const DECRYPT_REFS = ['cipher-input', 'private-pem', 'private-file', 'decrypt', 'decrypt-error', 'decrypt-output', 'notice'];

describe.each([
  ['options', OPTIONS_REFS],
  ['popup', POPUP_REFS],
  ['decrypt', DECRYPT_REFS],
] as const)('%s page source', (name, refs) => {
  const page = parsePage(name);

  it('loads only its own script and style file, under the names the build writes', () => {
    expect([...page.querySelectorAll('script')].map((item) => item.getAttribute('src'))).toEqual([`${name}.js`]);
    expect([...page.querySelectorAll('link')].map((item) => item.getAttribute('href'))).toEqual([`${name}.css`]);
    expect(page.querySelectorAll('img, iframe, object, embed, base, form').length).toBe(0);
    // The build puts the shared style in the place of the one import.
    const style = readPage(name, 'style.css').replace(/^@import "\.\.\/options\/style\.css";/, '');
    expect(style).not.toMatch(/@import|url\(/);
    // The script must find the whole body.
    expect(page.body.lastElementChild?.tagName).toBe('SCRIPT');
  });

  it('has no inline script, style or handler, which the Content-Security-Policy would block', () => {
    expect(page.querySelector('script')?.textContent).toBe('');
    expect(page.querySelectorAll('style, [style]').length).toBe(0);
    const handlers = [...page.querySelectorAll('*')].flatMap((element) =>
      element.getAttributeNames().filter((attribute) => attribute.startsWith('on')),
    );
    expect(handlers).toEqual([]);
  });

  it('has every stable name exactly once', () => {
    for (const ref of refs) expect(page.querySelectorAll(`[data-ref="${ref}"]`).length, ref).toBe(1);
  });

  it('is Vietnamese and labels every field', () => {
    expect(page.documentElement.lang).toBe('vi');
    for (const field of page.querySelectorAll<HTMLInputElement>('input, select, textarea')) {
      expect(field.closest('label') ?? page.querySelector(`label[for="${field.id}"]`), field.outerHTML).not.toBeNull();
    }
    // Every element named by another one is there.
    for (const attribute of ['aria-labelledby', 'aria-describedby', 'for']) {
      for (const element of page.querySelectorAll(`[${attribute}]`)) {
        expect(page.querySelectorAll(`[id="${element.getAttribute(attribute)}"]`).length, element.outerHTML).toBe(1);
      }
    }
  });
});

it.each(['options', 'popup'] as const)('the %s page opens both kinds of Teams in a new tab and announces its status', (name) => {
  const page = parsePage(name);
  const links = [...page.querySelectorAll<HTMLAnchorElement>('a:not([download])')];
  expect(links.map((link) => link.getAttribute('href'))).toEqual(TEAMS_ORIGINS.map((origin) => `${origin}/`));
  for (const link of links) {
    expect(link.target).toBe('_blank');
    expect(link.rel).toContain('noopener');
  }
  expect(page.querySelector('[data-ref="status"]')?.getAttribute('aria-live')).toBe('polite');
});

it('the options page hands out the stand-alone page under the name the build writes, which itself links to nothing', () => {
  const link = parsePage('options').querySelector('[data-ref="download-page"]')!;
  expect([link.getAttribute('href'), link.getAttribute('download')]).toEqual(['giai-ma.html', 'giai-ma.html']);
  expect(parsePage('decrypt').querySelectorAll('a, [src]:not(script), [href]:not(link)').length).toBe(0);
});

it('the setting has the name that the error about a missing code block tells people to look for', () => {
  const name = parsePage('options').querySelector('#code-block-label')?.textContent;
  expect(name).toBeTruthy();
  expect(describeError('NO_CODE')).toContain(`"${name}"`);
});

it.each(['options', 'decrypt'] as const)(
  'the %s page keeps the browser from storing, spell checking or showing a pasted private key',
  (name) => {
    const field = parsePage(name).querySelector('[data-ref="private-pem"]')!;
    expect(field.getAttribute('spellcheck')).toBe('false');
    expect(field.getAttribute('autocomplete')).toBe('off');
    expect(field.classList.contains('secret')).toBe(true);
    // The stand-alone page takes the style of the options page.
    expect(readPage('options', 'style.css')).toMatch(/\.secret \{ -webkit-text-security: disc; \}/);
  },
);
