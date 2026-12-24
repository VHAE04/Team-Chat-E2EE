<div align="center">

<img src="src/icons/128.png" alt="" width="96">

# Team Chat E2EE

**Mã hoá đầu cuối cho từng cuộc chat trên Microsoft Teams web.**

Extension cho Chrome và Edge (120 trở lên) · Manifest V3 · Không cần máy chủ

[Cài đặt](#cài-đặt) · [Bắt đầu](#bắt-đầu) · [Bảo mật](#bảo-mật) · [Hướng dẫn đầy đủ](docs/HUONG-DAN.md) · [Kiến trúc](docs/KIEN-TRUC.md)

</div>

> **English:** Team Chat E2EE is a Chrome/Edge extension that adds per-conversation end-to-end encryption to Microsoft Teams on the web.
> Messages are encrypted in your browser with AES-256-GCM, and the message key is wrapped for each recipient with RSA-OAEP.
> There is no server. The interface and docs are in Vietnamese.
<img width="463" height="155" alt="image" src="https://github.com/user-attachments/assets/39a2a573-3b74-49e5-a660-9bc310356182" />
<img width="886" height="682" alt="image" src="https://github.com/user-attachments/assets/76c10e1a-ff1a-466c-ab9e-826671fd2232" />

Người ngoài sẽ thấy kiểu 
<img width="1217" height="416" alt="image" src="https://github.com/user-attachments/assets/edefcbd3-208e-4ef6-a035-35ae898dba54" />


Tin được mã hoá trên máy bạn trước khi vào ô soạn tin của Teams. Teams chỉ nhận và lưu phần mã; người nhận có extension
và đúng khoá thì đọc được ngay trong khung chat. Trong trình duyệt, extension hiện với tên **Mã hoá chat cho Teams**.

## Tính năng

- **Bật, tắt theo từng cuộc chat**: chat riêng, nhóm, hoặc chat với chính mình.
- **Tự động giải mã** ngay trong khung chat, có khung màu cho biết trạng thái của tin.
- **Trao đổi khoá trong Teams**: gửi public key bằng một nút bấm, so dấu vân tay để phát hiện khoá bị tráo.
- **Chặn gửi nhầm**: khi mã hoá đang bật, extension chặn gửi chữ thường từ ô của Teams. Không chắc thì không gửi.
- **Đọc được ở máy không có extension**: chép phần mã rồi mở bằng `giai-ma.html`, một trang chạy không cần mạng.
- **Không gửi dữ liệu ra ngoài**: không có máy chủ riêng, không thu thập dữ liệu, không dùng thư viện ngoài lúc chạy.

Hoạt động trên `teams.cloud.microsoft` (công ty, trường học) và `teams.live.com` (cá nhân).

## Cài đặt

1. Tải file zip ở mục **Releases** của repo và giải nén vào một thư mục cố định, hoặc [tự build](#phát-triển) rồi dùng thư mục `dist/`.
2. Mở `chrome://extensions` (Edge: `edge://extensions`) và bật **Chế độ dành cho nhà phát triển**.
3. Bấm **Tải tiện ích đã giải nén** và chọn thư mục đó.
4. Tải lại tab Teams (F5).

> [!WARNING]
> Đừng bấm **Xoá** extension khi cập nhật: Chrome sẽ xoá luôn khoá của bạn. Xem cách cập nhật trong [hướng dẫn](docs/HUONG-DAN.md).

## Bắt đầu

1. Tạo khoá mới, hoặc nhập khoá RSA có sẵn, trong trang của extension.
2. Mở cuộc chat và bấm **Gửi public key của tôi** trên thanh phía trên ô soạn tin. Người kia làm tương tự.
3. Bấm **Dùng khoá này cho cuộc chat này** trên khoá bạn nhận được.
4. Gọi điện so **dấu vân tay** của khoá với nhau.
5. Bật mã hoá, gõ vào ô có khung xanh rồi nhấn Enter.

Hãy **sao lưu private key** ngay sau khi tạo. Mất khoá là mất khả năng đọc các tin đã mã hoá cho khoá đó.

## Bảo mật

| Thành phần | Cách làm |
| --- | --- |
| Nội dung tin | AES-256-GCM, mỗi tin một khoá và nonce ngẫu nhiên |
| Khoá của tin | Bọc riêng cho từng người nhận bằng RSA-OAEP SHA-256 |
| Khoá RSA | Tạo mới 2048, 3072 (mặc định) hoặc 4096 bit |
| Thư viện mật mã | Web Crypto có sẵn trong trình duyệt |
| Quyền của extension | `storage` và hai địa chỉ Teams ở trên |

**Những gì extension không bảo vệ được:**

- **Chỉ mã hoá chữ.** Tệp, ảnh, cảm xúc, tên cuộc chat, người gửi và giờ gửi thì không.
- **Private key không có mật khẩu bảo vệ.** Ai đọc được hồ sơ Chrome của bạn thì lấy được khoá.
- **Tin không được ký.** Việc ai gửi vẫn dựa vào tài khoản Teams.
- **Không có forward secrecy.** Lộ private key là lộ mọi tin đã mã hoá cho khoá đó.
- **Trang Teams vẫn là nơi hiện chữ gốc**, nên mã độc chạy trên trang đó có thể đọc được.

Dự án chưa được bên độc lập kiểm định bảo mật. Hãy cân nhắc trước khi dùng cho thông tin quan trọng, và tuân thủ quy định của tổ
chức bạn về việc mã hoá tin nhắn.

Đừng đăng private key hoặc nội dung tin thật khi báo lỗi.

## Phát triển

Cần Node.js 22.12 trở lên (bản 22 hoặc 24).

```bash
npm install
npm run build        # tạo dist/, dùng để nạp vào Chrome
npm run dev          # tự build lại khi sửa code
npm test             # test đơn vị
npm run typecheck
npm run test:e2e     # chạy trên Chromium thật với trang Teams giả lập
npm run package      # tạo file zip trong release/, cần có lệnh zip
```

Test E2E cần Chromium do Playwright tải về, hoặc đường dẫn trong biến `CHROMIUM_PATH`.

| Thư mục | Nội dung |
| --- | --- |
| `src/background` | Service worker: giữ khoá, mã hoá, giải mã, phân quyền |
| `src/crypto` | Đọc file khoá và định dạng tin mã hoá |
| `src/content` | Phần chạy trên trang Teams |
| `src/bridge` | Cầu nối với trình soạn thảo của Teams |
| `src/ui` | Trang cài đặt, popup và trang giải mã |
| `tests` | Test đơn vị và E2E |

Extension dựa vào cấu trúc trang Teams nên có thể hỏng khi Microsoft đổi giao diện. Cách sửa nằm trong
[tài liệu kiến trúc](docs/KIEN-TRUC.md#khi-teams-đổi-giao-diện).

## Miễn trừ

Đây là dự án độc lập, không thuộc Microsoft và không được Microsoft bảo trợ. Microsoft Teams là nhãn hiệu của Microsoft.
