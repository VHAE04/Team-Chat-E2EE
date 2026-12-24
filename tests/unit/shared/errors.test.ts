import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MAX_RECIPIENTS } from '../../../src/shared/constants';
import { AppError, describeError, errorCodeOf, isErrorCode } from '../../../src/shared/errors';

describe('errors', () => {
  it('knows its own codes only', () => {
    expect(isErrorCode('CORRUPT')).toBe(true);
    for (const value of ['', 'corrupt', 'toString', '__proto__', 'constructor', 1, null, undefined, {}, ['CORRUPT']]) {
      expect(isErrorCode(value)).toBe(false);
    }
  });

  it('carries its code and the text for the user', () => {
    const error = new AppError('KEY_MISMATCH');
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('AppError');
    expect(error.code).toBe('KEY_MISMATCH');
    expect(error.message).toBe(describeError('KEY_MISMATCH'));
    expect(error.message).toBe('Private key và public key này không phải một cặp.');
  });

  it('tells the user what to do, and names buttons and headings that exist', () => {
    expect(describeError('NOT_FOR_ME')).toMatch(/nhập lại file đó.*gửi public key của bạn/);
    expect(describeError('ATTACHMENT')).toMatch(/gỡ tệp hoặc ảnh.*tắt đi để thấy ô của Teams.*bật lại/);
    expect(describeError('MAYBE_SENT')).toMatch(/không rõ tin đã đi chưa.*Trước khi gửi lại.*xem tin đã có ở đó chưa/);
    // Reloading the page loses what is typed in the encrypted input.
    expect(describeError('EXTENSION_RELOADED')).toMatch(/sao chép phần bạn đang gõ dở.*\(F5\)/);
    expect(describeError('TOO_MANY_KEYS')).toContain(`tối đa ${MAX_RECIPIENTS} khoá`);
    const options = readFileSync(join(process.cwd(), 'src/ui/options/index.html'), 'utf8');
    for (const [, name] of describeError('NOT_FOR_ME').matchAll(/"([^"]+)"/g)) expect(options).toContain(`>${name}<`);
  });

  it('explains a marker without readable code to the reader and to the sender', () => {
    const text = describeError('NO_CODE');
    expect(text).toMatch(/không đọc được phần mã.*cập nhật extension/);
    // The advice for the sender names the setting; it helps the next message only, not the one on screen.
    expect(text).toMatch(/tin bạn gửi luôn bị như vậy.*"Gửi phần mã trong khối code".*gửi lại tin/);
  });

  it('says how to take a public key out of a message, where it is not a .pem file', () => {
    expect(describeError('BAD_PEM')).toMatch(/BEGIN và END.*public key trong tin nhắn.*nguyên khối code/);
  });

  it('gives INTERNAL for everything that is not an AppError', () => {
    expect(errorCodeOf(new AppError('EMPTY'))).toBe('EMPTY');
    for (const value of [new Error('EMPTY'), { code: 'EMPTY' }, 'EMPTY', null, undefined]) {
      expect(errorCodeOf(value)).toBe('INTERNAL');
    }
  });
});
