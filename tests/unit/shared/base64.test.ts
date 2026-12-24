import { describe, expect, it } from 'vitest';
import { base64ToBytes, bytesToBase64 } from '../../../src/shared/base64';

describe('base64', () => {
  it('agrees with node for every length and byte value', () => {
    for (const length of [0, 1, 2, 3, 4, 255, 256, 0x8000 - 1, 0x8000, 0x8000 + 1, 100_000]) {
      const bytes = Uint8Array.from({ length }, (_, i) => (i * 7 + (i >> 8)) & 0xff);
      const text = Buffer.from(bytes).toString('base64');
      expect(bytesToBase64(bytes)).toBe(text);
      expect(Buffer.from(base64ToBytes(text)!).equals(Buffer.from(bytes))).toBe(true);
    }
  });

  it('encodes only the part a view shows', () => {
    expect(bytesToBase64(Uint8Array.of(0, 65, 66, 67, 0).subarray(1, 4))).toBe('QUJD');
  });

  it('returns null for anything that is not standard padded base64', () => {
    for (const text of ['Q', 'QQ', 'QUI', 'QQ=', 'QQ===', '=', '====', 'QU=D', 'QUJD=', 'QU-_', ' QUJD', 'QUJD\n', 'QÚJD']) {
      expect(base64ToBytes(text)).toBeNull();
    }
  });
});
