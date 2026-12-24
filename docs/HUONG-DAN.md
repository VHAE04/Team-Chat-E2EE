# Mã hoá chat cho Teams: hướng dẫn dùng

Extension cho Chrome và Edge. Bạn bật hoặc tắt mã hoá riêng cho từng cuộc chat. Extension chạy trên hai địa chỉ:

- `https://teams.cloud.microsoft`: Teams của công ty, trường học
- `https://teams.live.com`: Teams cá nhân

Để đọc và gửi tin mã hoá ngay trong Teams, mỗi người cần cài extension và dùng Teams trên trình duyệt. Ở nơi không có extension vẫn chép
được phần mã để giải mã chỗ khác, xem mục **Đọc tin ở nơi không có extension**.

## Cài đặt

1. Giải nén file `teams-chat-encrypt-v1.1.1.zip` vào một thư mục cố định.
2. Mở `chrome://extensions` (Edge: `edge://extensions`) và bật **Chế độ dành cho nhà phát triển** (Developer mode) ở góc trên.
3. Bấm **Tải tiện ích đã giải nén** (Load unpacked) và chọn thư mục đó. Trang thiết lập khoá tự mở ra.
4. Nếu đang mở Teams thì tải lại tab đó (F5).

Khi cập nhật: giải nén bản mới, bấm **Tải tiện ích đã giải nén** và chọn thư mục mới, rồi F5 tab Teams. Chrome thay bản cũ bằng bản mới và
giữ nguyên khoá. Đừng bấm **Xoá** (Remove), vì Chrome sẽ xoá luôn khoá đã lưu.

**Từ 1.0.x lên 1.1.x, mọi người trong cuộc chat phải cùng cập nhật.** Bản 1.1.x đọc được tin của bản cũ, nhưng bản cũ không đọc được tin của
bản 1.1.x. Hai bản 1.1.0 và 1.1.1 đọc được tin của nhau.

## Lần đầu dùng

1. **Tạo khoá của bạn**, hoặc nhập `private.pem` và `public.pem` có sẵn. File có dòng `BEGIN`/`END` bị lặp đôi vẫn đọc được.
2. Mở cuộc chat với người kia. Trên ô soạn tin có thanh mã hoá, bấm **Gửi public key của tôi**.
3. Người kia làm tương tự. Khi public key của họ hiện ra trong khung chat, bấm **Dùng khoá này cho cuộc chat này**
   (trong nhóm: **Thêm khoá này**). Cách khác: bấm **Nhập khoá** trên thanh rồi dán public key của họ.
4. Gọi điện đọc cho nhau **dấu vân tay** của khoá và so xem có khớp không. Bước này để chắc rằng không ai tráo khoá ở giữa.
5. Bật công tắc mã hoá. Ô soạn tin đổi thành ô có khung xanh, gõ vào đó rồi Enter để gửi.

Muốn thử một mình: mở cuộc chat với chính bạn (Notes to self) và bật mã hoá, ở đó không cần khoá của ai khác.

## Đọc tin

- Tin mã hoá được tự động giải mã và có **khung xanh lá**. Không cần bật công tắc.
- **Khung đỏ**: tin bị hỏng, hoặc được mã hoá cho khoá khác. Lý do ghi ngay trong khung.
- **Khung xanh dương**: có người gửi public key.
- Mọi tin khác được giữ nguyên, extension không đụng vào.

## Đọc tin ở nơi không có extension

Ở app Teams trên máy tính, trên điện thoại hay trên máy lạ, tin mã hoá hiện ra gồm hai phần:

```
<@@#@!#$@|Kq7#Zx9!vR4$Tn2@|#$@!#@@>     dấu nhận biết
E1{AQKm8f…==}                            phần mã, nằm trong khối code
```

Bấm nút **Copy** của khối code để chép phần mã, rồi giải mã bằng một trong hai cách:

1. **Trên máy có extension:** mở trang của extension, dán vào mục **Giải mã tin đã chép**. Không cần chọn file khoá.
2. **Trên máy không có extension:** mở file `giai-ma.html`, dán phần mã và chọn file `private.pem`. Trang này chạy ngay trên máy, không cần
   mạng và không gửi gì ra ngoài. Tải nó trong trang của extension, cùng mục ở trên.

Trang giải mã cần private key của bạn, nên chỉ mở file lấy từ nơi bạn tin. Trên điện thoại, trình duyệt thường không chạy được file HTML lưu
trong máy: hãy đặt file lên một trang `https` của bạn nếu cần dùng ở đó.

## Những điều nên biết

- **Chỉ mã hoá chữ.** Tệp, ảnh, cảm xúc, tên cuộc chat, giờ gửi và người gửi thì không. Nếu ô của Teams đang có tệp đính kèm thì extension
  không gửi: hãy tắt mã hoá, gỡ tệp rồi bật lại.
- **Trả lời kèm trích dẫn và sửa tin** không dùng được trong cuộc chat đang bật mã hoá: trích dẫn của tin mã hoá bị bỏ đi, còn sửa tin thì
  bị chặn, vì Teams sẽ lưu bản sửa thành chữ thường.
- **Ứng dụng Teams trên máy tính và điện thoại** chỉ thấy dấu nhận biết và phần mã.
- **Nhóm chat**: cần public key của từng người. Ai chưa có khoá trong danh sách thì không đọc được tin.
- Private key nằm trong bộ nhớ của extension trên máy này và **không có mật khẩu bảo vệ**. Người mở được hồ sơ Chrome của bạn thì lấy được khoá.
- Chữ gốc không được gửi lên máy chủ và không nằm trong ô soạn hay bản nháp của Teams. Nhưng nó hiện trên trang Teams để bạn đọc, nên
  một đoạn mã trên trang đó nếu cố tình tìm thì vẫn đọc được.
- Extension không ký tin. Khung xanh nghĩa là "tin này đã được mã hoá cho bạn", còn ai gửi thì vẫn dựa vào tài khoản Teams.

## Sao lưu và chuyển máy

**Mất private key là mất hết tin cũ.** Trong trang của extension, bấm **Sao lưu private key** và cất file ở nơi an toàn. Không gửi file này cho ai.

Khi tạo hoặc nhập khoá mới, khoá cũ vẫn được giữ để đọc tin cũ, nhưng bạn phải gửi public key mới cho mọi người. Nút sao lưu ở trên
chỉ lưu khoá đang dùng: mỗi khoá trong mục **Khoá cũ** có nút **Sao lưu** riêng.

Trên máy mới, nhập các file khoá cũ trước và **khoá đang dùng sau cùng**, vì khoá nhập sau cùng là khoá được dùng để gửi.

## Khi có trục trặc

| Hiện tượng | Cách xử lý |
| --- | --- |
| Không thấy thanh mã hoá trên ô soạn tin | F5 lại tab Teams. Kiểm tra địa chỉ là `teams.cloud.microsoft` hoặc `teams.live.com`. |
| "Tin này được mã hoá cho khoá khác" | Người gửi đang dùng public key cũ của bạn, hoặc của người khác. Gửi lại public key cho họ. Nếu bạn còn file private key cũ thì nhập lại file đó. |
| "Teams chưa nhận lệnh gửi" | Nội dung vẫn còn trong ô xanh, bấm gửi lại. |
| "không rõ tin đã đi chưa" | Trang Teams thay đổi đúng lúc tin đang gửi, thường là vì bạn đổi cuộc chat. Xem lại cuộc chat của tin đó trước khi gửi lần nữa, để tránh gửi trùng. |
| Người kia thấy ký tự lạ dù đã cài extension | Họ đang dùng bản 1.0.x. Gửi họ bản mới. |
| Tin bạn gửi luôn báo "không có phần mã đọc được" | Trong trang của extension, tắt **Gửi phần mã trong khối code**. Tin vẫn được mã hoá, chỉ không còn nút Copy. |
| Vẫn không chạy | Mở một cuộc chat đang có tin nhắn, bấm **Khoá**, **Nhập khoá** hoặc **Kiểm tra** trên thanh, rồi bấm **Kiểm tra tương thích với Teams**. Dòng có dấu ✗ là phần Microsoft có thể đã đổi. Danh sách này không chứa tên hay nội dung chat nên chép gửi đi được. |
