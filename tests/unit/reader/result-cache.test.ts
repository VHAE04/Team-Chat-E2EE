import { describe, expect, it, vi } from 'vitest';
import { createResultCache } from '../../../src/content/reader/result-cache';
import { AppError } from '../../../src/shared/errors';

describe('createResultCache', () => {
  it('drops the entry that was not used for the longest time', async () => {
    const cache = createResultCache(async (wire: string) => wire.toUpperCase(), 2);
    await cache.load('a');
    await cache.load('b');
    cache.peek('a');
    await cache.load('c');
    expect(cache.peek('b')).toBeNull();
    expect(cache.peek('a')).toEqual({ ok: true, value: 'A' });
    expect(cache.peek('c')).toEqual({ ok: true, value: 'C' });
  });

  it('keeps answers but not failures after forgetFailures()', async () => {
    const ask = vi.fn(async (wire: string) => {
      if (wire === 'bad') throw new AppError('CORRUPT');
      return wire;
    });
    const cache = createResultCache(ask);
    await cache.load('good');
    expect(await cache.load('bad')).toEqual({ ok: false, code: 'CORRUPT' });
    await cache.load('bad');
    expect(ask).toHaveBeenCalledTimes(2);
    cache.forgetFailures();
    expect(cache.peek('bad')).toBeNull();
    expect(cache.peek('good')).toEqual({ ok: true, value: 'good' });
  });

  it('turns an unexpected error into INTERNAL', async () => {
    const cache = createResultCache(async () => Promise.reject(new Error('secret detail')));
    expect(await cache.load('x')).toEqual({ ok: false, code: 'INTERNAL' });
  });
});
