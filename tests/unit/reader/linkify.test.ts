// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { linkify } from '../../../src/content/reader/linkify';
import { h } from '../../../src/content/ui/dom';

function render(text: string) {
  const box = h('div', {}, ...linkify(text));
  expect(box.textContent).toBe(text);
  return [...box.querySelectorAll('a')];
}

describe('linkify', () => {
  it('makes http and https addresses safe anchors and keeps the text around them', () => {
    const links = render('xem http://a.vn/x?y=1, rồi (https://b.vn/z).');
    expect(links.map((a) => a.textContent)).toEqual(['http://a.vn/x?y=1', 'https://b.vn/z']);
    for (const a of links) {
      expect(a.target).toBe('_blank');
      expect(a.rel).toBe('noopener noreferrer');
    }
  });

  it('keeps brackets that belong to the address', () => {
    expect(render('https://vi.wikipedia.org/wiki/RSA_(m%C3%A3)')[0]!.textContent).toContain('(m%C3%A3)');
  });

  it.each([
    'javascript:alert(1)',
    'JaVaScRiPt://x%0aalert(1)',
    'data:text/html,<b>x</b>',
    'file:///etc/passwd',
    'xhttps://a.vn',
    'https://',
    'http://[bad',
    'không có gì',
  ])('makes no anchor of %s', (text) => {
    expect(render(text)).toEqual([]);
  });

  it('ends an address at a quote, a bracket or a character that reverses the text', () => {
    expect(render('https://a.vn/"onclick="x')[0]!.getAttribute('href')).toBe('https://a.vn/');
    expect(render('https://a.vn/\u202egnp.exe')[0]!.getAttribute('href')).toBe('https://a.vn/');
    expect(render('https://a.vn/<img>')[0]!.getAttribute('href')).toBe('https://a.vn/');
  });
});
