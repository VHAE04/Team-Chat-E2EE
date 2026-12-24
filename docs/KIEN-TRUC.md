# Kiến trúc

Tài liệu cho người sửa code. Cách dùng nằm ở [HUONG-DAN.md](HUONG-DAN.md), cấu trúc trang Teams ở [teams-dom.md](teams-dom.md).

## Lệnh

```bash
npm install          # chỉ cần khi sửa code; extension không dùng thư viện ngoài lúc chạy
npm run build        # tạo dist/, dùng cho "Load unpacked"
npm run package      # tạo thêm release/teams-chat-encrypt-v<version>.zip và release/giai-ma.html
npm test             # test đơn vị
npm run test:e2e     # build rồi chạy kịch bản trên Chromium thật (không mở cửa sổ)
npm run typecheck
```

Test E2E dùng Chromium mà Playwright đã tải về (`~/.cache/ms-playwright`), hoặc đường dẫn trong biến `CHROMIUM_PATH`.
Chrome bản thường không cho nạp extension từ dòng lệnh.

## Các phần

| Thư mục | Chạy ở đâu | Việc |
| --- | --- | --- |
| `src/background` | service worker | Giữ khoá trong `chrome.storage.local`, mã hoá, giải mã, kiểm tra ai được gọi gì |
| `src/crypto` | service worker | Đọc file khoá, định dạng tin mã hoá |
| `src/content` | content script trên trang Teams | Thanh mã hoá, ô nhập riêng, đọc tin, chặn gửi nhầm |
| `src/bridge` | thế giới JS của trang Teams | Ghi phần mã vào CKEditor, vì content script không với tới `ckeditorInstance` |
| `src/ui` | trang của extension | Trang thiết lập khoá và popup |
| `src/ui/decrypt` | một file HTML riêng, `giai-ma.html` | Giải mã ở máy không có extension, không dùng gì của `chrome.*` |
| `src/shared` | mọi nơi | Hằng số, kiểu dữ liệu, giao thức RPC, câu báo lỗi |

`src/content/contracts.ts` mô tả ranh giới giữa các phần của content script; `src/content/index.ts` nối chúng lại.

## Đường đi của một tin

1. Người dùng gõ vào ô của extension. Ô này nằm trong shadow root đóng, và `guard/input-shield.ts` chặn sự kiện bàn phím trước khi trang thấy.
2. `chatbar` gửi chữ gốc cho service worker (`message.encrypt`) và nhận lại chuỗi đã mã hoá.
3. `teams/sender.ts` ghi chuỗi đó vào ô của Teams, dòng thứ hai trong khối code, **đọc lại để chắc rằng ô chứa đúng chuỗi đó và vẫn đúng cuộc
   chat**, rồi mới bấm nút gửi. API của trình soạn không có cách nào đã biết để tạo khối code của Teams, nhưng Teams tự tạo khi được dán
   `<pre><code>`. Không tạo được thì gửi dạng chữ thường: tin vẫn được mã hoá, chỉ thiếu nút Copy. Ô không biết khối code thì không thử lại nữa;
   dán bị chậm thì tin sau thử lại. Teams tạo ô mới cho mỗi cuộc chat, nên mỗi ô được thử riêng.
4. Ở phía nhận, `reader` thấy tin bắt đầu bằng dấu hiệu, nhờ service worker giải mã, rồi hiện chữ gốc trong shadow root đóng.

Không gõ thẳng vào ô của Teams vì ô đó lưu nháp và có gắn Microsoft Editor: chữ gốc sẽ rời tay người dùng trước khi được mã hoá.

## Nguyên tắc

- **Không chắc thì không gửi.** Cuộc chat vừa đổi, thiếu khoá, ghi không khớp, có tệp đính kèm: đều dừng lại, giữ nguyên chữ và báo lý do.
- **Không đụng vào tin không có dấu hiệu.** Không thêm thuộc tính, không bọc thẻ.
- **Private key không ra khỏi service worker**, trừ khi người dùng tự bấm sao lưu. `background/access.ts` từ chối content script gọi các lệnh về private key.
- **Không tự nhận khoá.** Thêm hay thay public key luôn cần một cú bấm thật của người dùng (`event.isTrusted`).
- Dữ liệu từ trang Teams và từ người khác là dữ liệu lạ: chỉ dựng DOM bằng `createElement` và `textContent`.

## Định dạng tin

Mọi thứ extension gửi đi là chữ, gồm hai dòng (`src/shared/wire.ts`):

```
<@@#@!#$@|Kq7#Zx9!vR4$Tn2@|#$@!#@@>
E1{<base64>}
```

- Dòng đầu là **dấu nhận biết**. Tin không bắt đầu bằng dòng này thì extension không đụng vào.
- Dòng sau nằm trong khối code, để nơi không có extension vẫn có nút Copy của Teams. `E1{…}` là tin mã hoá, `K1{…}` là public key
  (SubjectPublicKeyInfo, DER). Dấu ngoặc cho biết phần mã bắt đầu và kết thúc ở đâu giữa những gì Teams thêm quanh khối code, như tên ngôn ngữ
  hay số dòng. Phần mã nằm trên một dòng, vì Teams từng làm mất dấu xuống dòng khi chép code.

Bản 1.0.x gửi một dòng liền: `<@@#@!#$@>E1<base64>`. Bản mới vẫn đọc được dạng này nhưng không gửi nữa.

Phần base64 của `E1` giống nhau ở cả hai bản:

```
1 byte     phiên bản, bằng 1
1 byte     số người nhận N, tính cả người gửi
N lần      8 byte đầu SHA-256 của public key | độ dài (2 byte, big endian) | khoá AES đã bọc bằng RSA-OAEP SHA-256
12 byte    nonce của AES-GCM
còn lại    nội dung UTF-8 mã hoá bằng AES-256-GCM, kèm 16 byte tag
```

Mỗi tin có khoá AES và nonce ngẫu nhiên riêng. Dữ liệu xác thực kèm theo (AAD) là chuỗi cố định `<@@#@!#$@>E1` và toàn bộ phần trước nonce, nên
sửa một bit nào cũng bị phát hiện. Người gửi cũng là một người nhận, để đọc lại được tin của mình. Một tin dài tối đa 36.000 ký tự sau khi mã
hoá (Teams khuyên giữ dưới 80 KB).

## Khi Teams đổi giao diện

1. Trong Teams, mở một cuộc chat đang có tin nhắn, bấm **Khoá** trên thanh rồi **Kiểm tra tương thích với Teams** để biết phần nào không còn tìm thấy.
2. Sửa selector trong `src/content/teams/selectors.ts`, cập nhật `docs/teams-dom.md` và trang giả lập `tests/e2e/mock`.
3. Chạy `npm test` và `npm run test:e2e`.

`manifest.json` có sẵn `key` để ID của extension không đổi khi nạp từ thư mục khác. Nếu đưa lên Chrome Web Store thì phải bỏ dòng này.
