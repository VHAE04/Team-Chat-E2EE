import { describe, expect, it } from 'vitest';
import { formatFingerprint, shortFingerprint } from '../../../src/shared/fingerprint';

const FINGERPRINT = '30f232a20ea2bf271c5d88e041b79a63ffffffffffffffffffffffffffffffff';

describe('fingerprints', () => {
  it('shows the first 128 bits in eight groups', () => {
    expect(formatFingerprint(FINGERPRINT)).toBe('30F2 32A2 0EA2 BF27 1C5D 88E0 41B7 9A63');
  });

  it('shows two groups where there is little room', () => {
    expect(shortFingerprint(FINGERPRINT)).toBe('30F2 32A2');
  });

  it('shows nothing for an empty value', () => {
    expect(formatFingerprint('')).toBe('');
    expect(shortFingerprint('')).toBe('');
  });
});
