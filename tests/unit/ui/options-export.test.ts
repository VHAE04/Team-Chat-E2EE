// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { describeError } from '../../../src/shared/errors';
import {
  click, count, fail, FP_A, FP_B, FP_C, get, identity, openPage, pageContent, settle, startOptions as start, text,
} from './support';

beforeEach(() => openPage('options'));

function watchDownloads() {
  const blobs: Blob[] = [];
  const names: string[] = [];
  URL.createObjectURL = vi.fn((blob: Blob) => (blobs.push(blob), 'blob:key'));
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    names.push(`${this.download} ${this.href}`);
  });
  return { blobs, names };
}

afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(URL, 'createObjectURL');
  Reflect.deleteProperty(URL, 'revokeObjectURL');
});

describe('taking keys out', () => {
  it('copies the public key', async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    await start({ identity: identity() });
    click('copy-public');
    await settle();
    expect(writeText).toHaveBeenCalledExactlyOnceWith('PUBLIC-PEM');
    expect(text('status')).toBe('Đã chép public key.');
  });

  it('does not claim a copy that the browser refused', async () => {
    vi.stubGlobal('navigator', { clipboard: { writeText: () => Promise.reject(new Error('denied')) } });
    await start({ identity: identity() });
    click('copy-public');
    await settle();
    expect(text('status')).toContain('Không chép được');
    expect(get('status').dataset.kind).toBe('error');
  });

  it('downloads the public key at once', async () => {
    const { blobs, names } = watchDownloads();
    const { background } = await start({ identity: identity() });
    click('download-public');
    await settle();
    expect(names).toEqual(['public.pem blob:key']);
    expect(await blobs[0]!.text()).toBe('PUBLIC-PEM');
    expect(background.calls('identity.exportPrivatePem')).toEqual([]);
  });

  it('asks for the private key only after the warning, and cleans up', async () => {
    const { blobs, names } = watchDownloads();
    const { background } = await start({ identity: identity() });
    click('download-private');
    await settle();
    expect(background.calls('identity.exportPrivatePem')).toEqual([]);
    expect(text('download-private')).toBe('Tôi hiểu, tải private.pem');
    // Only this key: the file holds none of the old ones.
    expect(text('download-note')).toContain('đều đọc được các tin đã mã hoá cho khoá này');
    expect(text('download-note')).toContain('đừng gửi cho bất kỳ ai');

    vi.useFakeTimers();
    try {
      click('download-private');
      await vi.advanceTimersByTimeAsync(5000);
    } finally {
      vi.useRealTimers();
    }
    expect(background.calls('identity.exportPrivatePem')).toEqual([{ fingerprint: FP_A }]);
    expect(names).toEqual(['private.pem blob:key']);
    expect(await blobs[0]!.text()).toBe('PRIVATE-PEM');
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:key');
    expect(pageContent()).not.toContain('PRIVATE-PEM');
    expect(document.querySelector('a[download]:not([data-ref])')).toBeNull();
    expect(text('download-private')).toBe('Sao lưu private key');
  });

  it('forgets a first click when another confirmation starts', async () => {
    const { names } = watchDownloads();
    await start({ identity: identity() });
    click('download-private');
    click('generate');
    expect(text('download-note')).toBe('');
    click('download-private');
    await settle();
    expect(names).toEqual([]);
  });

  it('asks again when another key has taken the place of the one the warning was about', async () => {
    const { names } = watchDownloads();
    const { background, store } = await start({ identity: identity(FP_A) });
    click('download-private');
    store.identity = identity(FP_B);
    background.stateChanged();
    await settle();
    expect(text('download-private')).toBe('Sao lưu private key');
    click('download-private');
    await settle();
    expect(names).toEqual([]);
    click('download-private');
    await settle();
    expect(background.calls('identity.exportPrivatePem')).toEqual([{ fingerprint: FP_B }]);
  });

  it('reports a failed export', async () => {
    const { names } = watchDownloads();
    await start({ identity: identity() }, { 'identity.exportPrivatePem': fail('FORBIDDEN') });
    click('download-private');
    click('download-private');
    await settle();
    expect(text('status')).toBe(describeError('FORBIDDEN'));
    expect(names).toEqual([]);
  });
});

describe('old keys', () => {
  const PEMS: Record<string, string> = { [FP_A]: 'PEM-A', [FP_B]: 'PEM-B', [FP_C]: 'PEM-C' };
  const twoOld = () =>
    start(
      { identity: identity(FP_A), old: [identity(FP_B), identity(FP_C)] },
      { 'identity.exportPrivatePem': ({ fingerprint = FP_A }) => ({ pem: PEMS[fingerprint]! }) },
    );

  it('are saved one by one, each after its own warning', async () => {
    const { blobs, names } = watchDownloads();
    const { background } = await twoOld();
    expect(text('old-keys')).toContain('chỉ lưu khoá đang dùng');
    expect([text('backup-old', 0), text('backup-old', 1)]).toEqual(['Sao lưu', 'Sao lưu']);
    expect(get('backup-old', 1).getAttribute('aria-label')).toBe('Sao lưu khoá cũ 1234 5678 90AB CDEF 1234 5678 90AB CDEF');
    click('backup-old', 1);
    await settle();
    expect(background.calls('identity.exportPrivatePem')).toEqual([]);
    expect(text('backup-old', 1)).toBe('Tôi hiểu, tải khoá cũ');
    expect(text('backup-old', 0)).toBe('Sao lưu');
    expect(count('cancel')).toBe(1);
    expect(get('old-key-list').children[1]!.textContent).toContain('đừng gửi cho bất kỳ ai');

    vi.useFakeTimers();
    try {
      click('backup-old', 1);
      await vi.advanceTimersByTimeAsync(5000);
    } finally {
      vi.useRealTimers();
    }
    expect(background.calls('identity.exportPrivatePem')).toEqual([{ fingerprint: FP_C }]);
    expect(names).toEqual(['private-cu-12345678.pem blob:key']);
    expect(await blobs[0]!.text()).toBe('PEM-C');
    expect(text('status')).toBe('Đã tải private-cu-12345678.pem. Hãy cất file ở nơi an toàn.');
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:key');
    expect(pageContent()).not.toContain('PEM-C');
    expect(text('backup-old', 1)).toBe('Sao lưu');
    expect(count('backup-old')).toBe(2);
  });

  it.each<[string, string, number]>([
    ['the backup of another old key', 'backup-old', 1],
    ['the backup of the current key', 'download-private', 0],
    ['deleting the same key', 'delete-old', 0],
    ['deleting another key', 'delete-old', 1],
    ['making a new key', 'generate', 0],
  ])('the warning for a backup does not confirm %s, nor the other way round', async (_name, ref, index) => {
    const { names } = watchDownloads();
    const { background } = await twoOld();
    const done = () =>
      (['identity.exportPrivatePem', 'identity.deleteOld', 'identity.generate'] as const).flatMap(background.calls);
    for (let round = 0; round < 2; round++) {
      click('backup-old', 0);
      await settle();
      click(ref, index);
      await settle();
    }
    expect(done()).toEqual([]);
    expect(names).toEqual([]);
    // Exactly one step waits for its second click: the one that was clicked last.
    expect(count('cancel')).toBe(1);
    click(ref, index);
    await settle();
    expect(done()).toHaveLength(1);
  });

  it('does not take a double click as the confirmation, and can be cancelled', async () => {
    const { names } = watchDownloads();
    await twoOld();
    get('backup-old').dispatchEvent(new MouseEvent('click', { detail: 1 }));
    // The list has been built again, so this is what the second click of the pair hits.
    get('backup-old').dispatchEvent(new MouseEvent('click', { detail: 2 }));
    await settle();
    expect(names).toEqual([]);
    click('cancel');
    expect(text('backup-old')).toBe('Sao lưu');
    click('backup-old');
    await settle();
    expect(names).toEqual([]);
  });

  it('keeps the keyboard focus on the button that waits for the second press', async () => {
    watchDownloads();
    await twoOld();
    get('backup-old', 1).focus();
    click('backup-old', 1);
    expect(document.activeElement).toBe(get('backup-old', 1));
  });

  it('reports a backup that failed', async () => {
    const { names } = watchDownloads();
    await start({ identity: identity(), old: [identity(FP_B)] }, { 'identity.exportPrivatePem': fail('BAD_REQUEST') });
    click('backup-old');
    click('backup-old');
    await settle();
    expect(text('status')).toBe(describeError('BAD_REQUEST'));
    expect(get('status').dataset.kind).toBe('error');
    expect(names).toEqual([]);
  });

  it('deletes the chosen one after a second click', async () => {
    const { background } = await start({ identity: identity(), old: [identity(FP_B), identity(FP_C)] });
    expect(get('old-keys').hidden).toBe(false);
    expect(text('old-key-list')).toContain('AAAA BBBB');
    click('delete-old', 1);
    expect(text('old-key-list')).toContain('vĩnh viễn không đọc được');
    expect(background.calls('identity.deleteOld')).toEqual([]);
    // A click on another row is not a confirmation for either of them.
    click('delete-old', 0);
    expect(background.calls('identity.deleteOld')).toEqual([]);
    click('delete-old', 1);
    click('delete-old', 1);
    await settle();
    expect(background.calls('identity.deleteOld')).toEqual([{ fingerprint: FP_C }]);
    expect(count('delete-old')).toBe(1);
    expect(text('status')).toBe('Đã xoá khoá cũ.');
  });
});
