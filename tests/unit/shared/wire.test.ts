import { describe, expect, it } from 'vitest';
import { LEGACY_MARKER, MARKER } from '../../../src/shared/constants';
import {
  canonicalWire,
  containsMarker,
  encryptedWire,
  encryptedWireLength,
  findWire,
  findWires,
  LONGEST_MARKER,
  normalizeWireText,
  parseWire,
  publicKeyWire,
  startsWithMarker,
  wireLines,
} from '../../../src/shared/wire';

const base64 = (fill: number, bytes: number): string => Buffer.alloc(bytes, fill).toString('base64');
/** As long as the smallest real message; no padding, so that its end cannot be seen. */
const BODY = base64(0x5a, 396);
const OTHER = base64(0x33, 397);
const ENCRYPTED = { kind: 'encrypted', body: BODY };
const old = (tag: string, body: string): string => `<@@#@!#$@>${tag}${body}`;

describe('writing', () => {
  it('puts the marker on one line and the kind with the body in braces on the next', () => {
    expect(encryptedWire('QUJD')).toBe('<@@#@!#$@|Kq7#Zx9!vR4$Tn2@|#$@!#@@>\nE1{QUJD}');
    expect(publicKeyWire('QUJD')).toBe('<@@#@!#$@|Kq7#Zx9!vR4$Tn2@|#$@!#@@>\nK1{QUJD}');
  });

  it('knows the length before the text exists', () => {
    for (const length of [0, 4, 400]) expect(encryptedWireLength(length)).toBe(encryptedWire('A'.repeat(length)).length);
  });

  it('splits a wire into its two lines', () => {
    expect(wireLines(encryptedWire('QUJD'))).toEqual({ marker: MARKER, code: 'E1{QUJD}' });
    expect(wireLines(MARKER)).toEqual({ marker: MARKER, code: '' });
  });

  it('uses a marker without anything Teams turns into something else', () => {
    expect(MARKER).not.toMatch(/[\s*_~`{}]|[:;]-?[()DPp]|<3/);
    // Neither marker may be the start of the other: which format follows depends on it.
    expect(MARKER.startsWith(LEGACY_MARKER)).toBe(false);
    expect(LONGEST_MARKER).toBe(MARKER.length);
  });
});

describe('parseWire', () => {
  it('reads both formats', () => {
    expect(parseWire(encryptedWire('QUJD'))).toEqual({ kind: 'encrypted', body: 'QUJD' });
    expect(parseWire(publicKeyWire('QUJD'))).toEqual({ kind: 'public-key', body: 'QUJD' });
    expect(parseWire(old('E1', 'QUJD'))).toEqual({ kind: 'encrypted', body: 'QUJD' });
    expect(parseWire(old('K1', 'QUJD'))).toEqual({ kind: 'public-key', body: 'QUJD' });
  });

  it('ignores spaces, line breaks and invisible characters, also inside the marker', () => {
    const noisy = `\ufeff \n${MARKER.slice(0, 9)}\u200b${MARKER.slice(9)}\r\n\u2060E\u00ad1 {QU\r\nJD\u00a0}\t`;
    expect(startsWithMarker(noisy)).toBe(true);
    expect(parseWire(noisy)).toEqual({ kind: 'encrypted', body: 'QUJD' });
    expect(normalizeWireText(noisy)).toBe(`${MARKER}E1{QUJD}`);
    expect(parseWire('\ufeff \n<@@#\u200b@!#$@>\u2060E\u00ad1QU\r\nJD\u00a0\t')).toEqual({ kind: 'encrypted', body: 'QUJD' });
  });

  it('reads the code among what Teams puts around it', () => {
    for (const text of [`${MARKER}\nPlain text\n1\nE1{QUJD}\nCopy`, `${MARKER}1E1{QUJD}Sao chép`]) {
      expect(parseWire(text)).toEqual({ kind: 'encrypted', body: 'QUJD' });
    }
  });

  it('leaves every message alone that does not start with a marker', () => {
    const others = [
      '',
      ' ',
      'xin chào',
      `xem này: ${encryptedWire(BODY)}`,
      `xem này: ${old('E1', BODY)}`,
      wireLines(encryptedWire(BODY)).code,
      `E1${BODY}`,
      encryptedWire(BODY).slice(1),
      '<@@#@!#$@',
      '<@@#@!#@$>E1QUJD',
      MARKER.slice(0, -1),
      MARKER.replace('Kq7', 'kq7'),
    ];
    for (const text of others) {
      expect(startsWithMarker(text), text).toBe(false);
      expect(parseWire(text), text).toBeNull();
    }
  });

  it('calls a marker without anything readable unknown', () => {
    for (const rest of ['', 'E1', 'E1QUJD', 'E1{QUJD', 'E2{QUJD}', 'e1{QUJD}', 'X1{QUJD}', '{QUJD}', 'E1QUJD}']) {
      expect(parseWire(`${MARKER}\n${rest}`), rest).toEqual({ kind: 'unknown' });
    }
    for (const rest of ['', 'E', 'E2QUJD', 'e1QUJD', 'X1QUJD', 'QUJD', 'E1{QUJD}', `E1AA{E1{${BODY}}}`]) {
      expect(parseWire(old('', rest)), rest).toEqual({ kind: 'unknown' });
    }
  });

  it('hands on an empty or damaged body, which the crypto module refuses', () => {
    expect(parseWire(old('E1', ''))).toEqual({ kind: 'encrypted', body: '' });
    expect(parseWire(encryptedWire(''))).toEqual({ kind: 'encrypted', body: '' });
    expect(parseWire(old('E1', 'QUJD thêm'))).toEqual({ kind: 'encrypted', body: 'QUJDthêm' });
  });

  it('gives nothing whose one spelling would be read as something else', () => {
    const hostile = [
      `${MARKER}E1{E1{QUJD}}`,
      `${MARKER}E1{{QUJD}}`,
      `${MARKER}E1{}K1{QUJD}`,
      `${MARKER}K1{<@@#@!#$@>E1QUJD}`,
      `${MARKER}${MARKER}E1{QUJD}`,
      old('E1', `}K1{QUJD}`),
      old('E1', old('K1', 'QUJD')),
    ];
    for (const text of hostile) {
      const parsed = parseWire(text)!;
      if (parsed.kind === 'unknown') continue;
      expect(parsed.body, text).not.toMatch(/[{}]/);
      expect(parseWire(canonicalWire(parsed)), text).toEqual(parsed);
      expect(findWire(canonicalWire(parsed))?.kind, text).toBe(parsed.kind);
    }
  });
});

describe('canonicalWire', () => {
  it('writes an old or noisy message the new way', () => {
    const parsed = parseWire(old('E1', 'QU JD'))!;
    expect(parsed.kind !== 'unknown' && canonicalWire(parsed)).toBe(encryptedWire('QUJD'));
    expect(canonicalWire({ kind: 'public-key', body: 'QUJD' })).toBe(publicKeyWire('QUJD'));
  });
});

describe('containsMarker', () => {
  it('finds both markers anywhere', () => {
    expect(containsMarker(`trả lời: ${MARKER.slice(0, 5)}\n${MARKER.slice(5)} x`)).toBe(true);
    expect(containsMarker(`trả lời: ${old('E1', 'QUJD')}`)).toBe(true);
    expect(containsMarker('<@@#@!#$@ E1{QUJD}')).toBe(false);
  });
});

describe('findWire', () => {
  const wire = encryptedWire(BODY);
  const { code } = wireLines(wire);
  const wrap = (text: string, eol: string): string => text.replace(/.{76}/g, `$&${eol}`);

  it.each<[string, string]>([
    ['a whole message', wire],
    ['only the code block', code],
    ['a language name and a button', `Plain Text\n${code}\nCopy`],
    ['a language name, a line number and a button run together', `Plain Text1${code}Copy`],
    ['a sender, a time and a reaction', `Nguyễn Văn An 14:05\n${wire}\n1 Like reaction.\nBình 14:06\nok`],
    ['no line break after the marker', wire.replace('\n', '')],
    ['line breaks in the base64', wrap(code, '\n')],
    ['Windows line breaks and indentation', wrap(wire, '\r\n    ')],
    ['invisible characters between all others', [...wire].join('\u200b')],
    ['spaces around the tag and the braces', code.replace('E1{', ' E 1 { ').replace('}', ' }')],
    ['quote marks, as in a file', `> ${MARKER}\n> ${code}`],
    ['the last brace not selected', code.slice(0, -1)],
    ['other text in braces before it', `LINE1{x} { } ${code}`],
    ['nested braces', `{{${code}}}`],
    ['an old message', old('E1', BODY)],
    ['an old message with line breaks', wrap(old('E1', BODY), '\n')],
    ['an old message broken inside the marker', `<@@#@\n!#$@>\nE1\n${BODY}`],
    ['an old message with a sender around it', `An 14:05\n${old('E1', BODY)}\nAn 14:06\nok`],
    ['an old message without its marker', `E1${BODY}`],
    ['an old message without its marker, with line breaks', wrap(`E1${BODY}`, '\n')],
  ])('reads %s', (_name, text) => {
    expect(findWire(text)).toEqual(ENCRYPTED);
  });

  it('sees the end of an old message that has padding', () => {
    const padded = base64(0x5a, 397);
    expect(findWire(`${old('E1', padded)} Minh gửi`)).toEqual({ kind: 'encrypted', body: padded });
  });

  it.each(['', ' \n', 'xin chào', '{}', 'E1', 'E1 là gì', `E1${'A'.repeat(99)}`, BODY, MARKER, '<@@#@!#$@>', 'E2{QUJD}'])(
    'finds nothing in %j',
    (text) => {
      expect(findWire(text)).toBeNull();
      expect(findWires(text)).toEqual([]);
    },
  );

  it('takes the first of two messages, whatever their formats', () => {
    const second = { kind: 'encrypted', body: OTHER };
    const pairs = [
      `${wire}\n${encryptedWire(OTHER)}`,
      `${code}${wireLines(encryptedWire(OTHER)).code}`,
      `${old('E1', BODY)}\n${old('E1', OTHER)}`,
      `${old('E1', BODY)}\n${encryptedWire(OTHER)}`,
      `${old('E1', BODY)} ${wireLines(encryptedWire(OTHER)).code}`,
      `${wire}\nBình 14:06\n${old('E1', OTHER)}`,
    ];
    for (const text of pairs) {
      expect(findWires(text), text).toEqual([ENCRYPTED, second]);
      expect(findWire(text), text).toEqual(ENCRYPTED);
    }
  });

  it('looks for one kind when asked', () => {
    const text = `${wire}\n${publicKeyWire(OTHER)}`;
    expect(findWire(text, 'public-key')).toEqual({ kind: 'public-key', body: OTHER });
    expect(findWire(text, 'encrypted')).toEqual(ENCRYPTED);
    expect(findWire(wire, 'public-key')).toBeNull();
  });

  it('lists damaged ones too, so that nobody is left out silently', () => {
    expect(findWires(`${publicKeyWire('QU…JD')}\n${publicKeyWire(BODY)}`)).toEqual([
      { kind: 'public-key', body: 'QU…JD' },
      { kind: 'public-key', body: BODY },
    ]);
    expect(findWires(old('K1', '!!!'))).toEqual([{ kind: 'public-key', body: '!!!' }]);
    expect(findWires(old('E1', 'QUJ'))).toEqual([{ kind: 'encrypted', body: 'QUJ' }]);
  });
});

describe('hostile text of 200 000 characters', () => {
  const units = [
    ' ', '\u200b', ' \u200b', 'A', 'E1', 'E1{', 'E1{}', 'K1{E1{', '{', '}', '<', '@', '=', 'E', 'E ', 'A ', '1 ',
    MARKER, `${MARKER}E1{`, LEGACY_MARKER, `${LEGACY_MARKER}E1`, `${LEGACY_MARKER}E1A `, '<@@#@!#$@', '< ', '<@ ',
  ];
  const starts = ['', '<', 'E', 'E1', 'E1{', `${MARKER}\nE1{`, `${LEGACY_MARKER}`, `${LEGACY_MARKER}E1`];
  const functions = { parseWire, findWires, startsWithMarker, containsMarker, normalizeWireText };

  it.each(Object.entries(functions))('is no trouble for %s', (_name, run) => {
    for (const unit of units) {
      for (const start of starts) {
        const text = `${start}${unit.repeat(Math.ceil(200_000 / unit.length))}!`;
        const begin = performance.now();
        run(text);
        // Linear work takes a few milliseconds, quadratic work many seconds.
        expect(performance.now() - begin, JSON.stringify([start, unit])).toBeLessThan(500);
      }
    }
  });
});
