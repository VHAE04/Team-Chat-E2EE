import { MAX_RECIPIENTS } from './constants';

/** Every way an operation can fail, with the Vietnamese text shown to the user. */
const DESCRIPTIONS = {
  NO_IDENTITY: 'Bạn chưa có khoá của mình. Hãy tạo khoá mới hoặc nhập khoá có sẵn trước.',
  NO_RECIPIENT: 'Chưa có public key của người nhận. Hãy nhập khoá của họ trước khi bật mã hoá.',
  BAD_PEM: 'Không đọc được khoá. Hãy dán nguyên nội dung file .pem, gồm cả dòng BEGIN và END. Nếu là public key trong tin nhắn, hãy sao chép nguyên khối code.',
  PRIVATE_KEY_GIVEN: 'Đây là private key. Ô này chỉ nhận public key. Đừng gửi private key cho bất kỳ ai.',
  PUBLIC_KEY_GIVEN: 'Đây là public key. Ô này cần private key.',
  ENCRYPTED_PEM:
    'Private key này đang được bảo vệ bằng mật khẩu. Hãy gỡ mật khẩu trước, ví dụ: openssl pkey -in private.pem -out private-moi.pem',
  UNSUPPORTED_KEY: 'Loại khoá này chưa được hỗ trợ. Extension dùng khoá RSA.',
  WEAK_KEY: 'Khoá quá ngắn nên không an toàn. Cần khoá RSA từ 2048 bit trở lên.',
  KEY_MISMATCH: 'Private key và public key này không phải một cặp.',
  TOO_MANY_KEYS: `Mỗi cuộc chat chỉ lưu được tối đa ${MAX_RECIPIENTS} khoá người nhận. Hãy xoá bớt khoá không còn dùng rồi thử lại.`,
  NOT_FOR_ME:
    'Tin này được mã hoá cho khoá khác, nên khoá của bạn không mở được. Nếu bạn còn file private key cũ, hãy nhập lại file đó ở mục "Khoá của tôi" trong trang cài đặt của extension. Nếu không, hãy gửi public key của bạn cho người gửi và nhờ họ gửi lại tin.',
  CORRUPT: 'Tin mã hoá bị hỏng hoặc bị mất một phần.',
  NO_CODE:
    'Tin này có dấu hiệu mã hoá nhưng extension không đọc được phần mã. Có thể phần mã đã bị mất, hoặc người gửi dùng extension bản mới hơn: hãy cập nhật extension của bạn. Nếu tin bạn gửi luôn bị như vậy, hãy tắt "Gửi phần mã trong khối code" trong trang cài đặt của extension rồi gửi lại tin.',
  TOO_LONG: 'Tin quá dài để mã hoá trong một lần gửi. Hãy chia thành nhiều tin ngắn hơn.',
  EMPTY: 'Chưa có nội dung để gửi.',
  WRONG_CHAT: 'Cuộc chat vừa đổi nên tin chưa được gửi. Nội dung bạn gõ vẫn còn trong cuộc chat trước đó.',
  MAYBE_SENT:
    'Trang Teams thay đổi đúng lúc tin đang được gửi nên không rõ tin đã đi chưa. Trước khi gửi lại, hãy mở đúng cuộc chat của tin đó và xem tin đã có ở đó chưa.',
  COMPOSER_NOT_FOUND: 'Không tìm thấy ô soạn tin của Teams nên tin chưa được gửi. Hãy mở lại cuộc chat rồi thử lại.',
  COMPOSER_WRITE_FAILED: 'Không đưa được tin vào ô soạn tin của Teams nên tin chưa được gửi. Hãy thử lại.',
  SEND_FAILED: 'Teams chưa nhận lệnh gửi nên tin chưa được gửi. Hãy thử lại.',
  ATTACHMENT:
    'Ô soạn tin của Teams đang có tệp hoặc ảnh, mà extension chỉ mã hoá được chữ, nên tin chưa được gửi. Hãy gỡ tệp hoặc ảnh đó rồi gửi lại. Nếu đang bật mã hoá, hãy tắt đi để thấy ô của Teams, gỡ xong thì bật lại.',
  FORBIDDEN: 'Thao tác này chỉ làm được trong trang cài đặt của extension.',
  BAD_REQUEST: 'Yêu cầu không hợp lệ, có thể vì dữ liệu vừa thay đổi. Hãy tải lại trang và thử lại.',
  // What the user has typed is kept in the page only, so it is gone after F5.
  EXTENSION_RELOADED:
    'Extension mã hoá vừa được cập nhật, tắt hoặc gỡ bỏ. Hãy sao chép phần bạn đang gõ dở (nếu có), rồi tải lại trang Teams (F5).',
  INTERNAL: 'Có lỗi ngoài dự kiến. Hãy thử lại. Nếu vẫn lỗi, hãy tải lại trang.',
} as const;

export type ErrorCode = keyof typeof DESCRIPTIONS;

export function isErrorCode(value: unknown): value is ErrorCode {
  return typeof value === 'string' && Object.hasOwn(DESCRIPTIONS, value);
}

export function describeError(code: ErrorCode): string {
  return DESCRIPTIONS[code];
}

/** The only error type that crosses module boundaries. Its message never contains key material or chat text. */
export class AppError extends Error {
  constructor(readonly code: ErrorCode) {
    super(DESCRIPTIONS[code]);
    this.name = 'AppError';
  }
}

/** The code of an AppError, INTERNAL for anything else. */
export function errorCodeOf(error: unknown): ErrorCode {
  return error instanceof AppError ? error.code : 'INTERNAL';
}
