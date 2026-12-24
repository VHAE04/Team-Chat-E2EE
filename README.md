<img src="src/icons/128.png" width="76" align="right" alt="Biểu tượng ổ khoá của extension">

# Team Chat E2EE

Extension Chrome và Edge **mã hoá đầu cuối từng cuộc chat trên Microsoft Teams web**. Tin được mã hoá ngay trên máy bạn trước khi vào Teams, nên Teams chỉ nhận và lưu phần mã. Người nhận có extension và đúng khoá thì đọc được ngay trong khung chat.

![Cuộc chat đang bật mã hoá: tin mã hoá nằm trong khung xanh lá, tin thường giữ nguyên](docs/images/cuoc-chat.png)

> [!IMPORTANT]
> Extension chỉ mã hoá **chữ trong tin nhắn**. Tệp, ảnh, cảm xúc, tên cuộc chat, người gửi và giờ gửi thì không. Hãy **sao lưu private key** ngay sau khi tạo: mất khoá là không đọc lại được các tin đã mã hoá cho khoá đó, và không ai khôi phục giúp được.

**English:** A Chrome/Edge extension that adds end-to-end encryption to individual chats on Microsoft Teams web. Messages are encrypted in your browser with AES-256-GCM, and the message key is wrapped for each recipient with RSA-OAEP. There is no server. Everyone in the chat needs the extension and each other's public key. The interface is in Vietnamese. To install: download `teams-chat-encrypt-v….zip` from [Releases](https://github.com/VHAE04/Team-Chat-E2EE/releases/latest), unzip it, open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and pick the folder that contains `manifest.json`.

## Cài đặt

Cần Chrome hoặc Edge bản 120 trở lên.

1. Mở trang [Releases](https://github.com/VHAE04/Team-Chat-E2EE/releases/latest), trong mục **Assets** tải file `teams-chat-encrypt-v….zip` rồi **giải nén** vào một thư mục cố định.
2. Mở Chrome, vào địa chỉ `chrome://extensions` (Edge: `edge://extensions`).
3. Bật **Developer mode** (*Chế độ dành cho nhà phát triển*), số 1 trong ảnh.
4. Bấm **Load unpacked** (*Tải tiện ích đã giải nén*), số 2, rồi chọn thư mục **có chứa file `manifest.json`**.
5. Extension hiện ra như số 3 với tên **Mã hoá chat cho Teams**, và trang cài đặt tự mở ở tab mới.
6. Bấm **F5** ở các tab Teams đang mở.

![Trang chrome://extensions: 1 là Developer mode, 2 là Load unpacked, 3 là extension sau khi cài](docs/images/cai-dat.png)

> [!WARNING]
> - **Đừng cài từ "Source code (zip)" hay Code → Download ZIP.** Đó là mã nguồn, phải build xong mới chạy được. Hãy lấy đúng file `teams-chat-encrypt-v….zip`.
> - **Đừng xoá hay dời thư mục sau khi cài.** Chrome chạy extension trực tiếp từ thư mục đó.
> - **Đừng bấm Remove** (*Xoá*) trên thẻ extension khi chưa sao lưu khoá: Chrome xoá luôn khoá đã lưu.

## Cách dùng

Mọi người trong cuộc chat đều cần cài extension và dùng Teams trên trình duyệt, ở `teams.cloud.microsoft` (công ty, trường học) hoặc `teams.live.com` (cá nhân). Bước 1 chỉ làm một lần, bước 2 làm một lần cho mỗi cuộc chat.

### 1. Tạo khoá của bạn

Mỗi người có một cặp khoá:

- **Public key** giống ổ khoá: đưa cho người khác để họ khoá tin gửi cho bạn.
- **Private key** giống chìa: chỉ bạn giữ, dùng để mở tin.
- **Dấu vân tay** là dãy ký tự ngắn của một public key, để hai người kiểm tra xem có đang cầm đúng khoá của nhau không.

Trong trang cài đặt, bấm **Tạo khoá**. Đã có sẵn cặp khoá RSA thì nhập ở khung bên phải.

![Trang cài đặt: dấu vân tay của khoá, khung tạo khoá mới và khung nhập khoá có sẵn](docs/images/trang-khoa.png)

| Nút | Tác dụng |
|---|---|
| **Tạo khoá** | Tạo cặp khoá mới, dài 2048, 3072 (nên dùng) hoặc 4096 bit. |
| **Nhập khoá** | Dùng cặp khoá RSA có sẵn, từ 2048 bit trở lên, file `.pem` không đặt mật khẩu. Ô public key có thể để trống. |
| **Chép public key**, **Tải public.pem** | Lấy public key để đưa cho người khác. Khoá này công khai được. |
| **Sao lưu private key** | Bấm nút này, rồi bấm tiếp **Tôi hiểu, tải private.pem** để lưu file về máy. Cất ở nơi an toàn và **không gửi cho ai**. |

Muốn mở lại trang này, bấm biểu tượng extension trên thanh công cụ rồi bấm **Khoá và cài đặt** (khi chưa có khoá, nút này tên là **Tạo hoặc nhập khoá**). Không thấy biểu tượng thì bấm hình mảnh ghép 🧩 và ghim nó ra.

### 2. Trao đổi public key

Mở cuộc chat với người kia trên Teams. Thanh mã hoá nằm ngay phía trên ô soạn tin.

![Trao đổi khoá: 1 là nút gửi public key của tôi, 2 là dấu vân tay của khoá nhận được, 3 là nút dùng khoá này](docs/images/trao-doi-khoa.png)

1. Bấm **Gửi public key của tôi**, số 1 trong ảnh. Người kia cũng làm như vậy.
2. Khi khoá của họ hiện ra trong khung chat, **gọi điện so dấu vân tay**, số 2. Người kia đọc dấu vân tay trong trang cài đặt của họ, bạn dò với thẻ khoá. Khớp hết thì mới chắc là không ai tráo khoá ở giữa.
3. Bấm **Dùng khoá này cho cuộc chat này**, số 3.

Cả hai bên đều làm đủ ba bước. Lưu khoá xong thì công tắc bật, tắt mới hiện ra trên thanh.

Có khoá của họ bằng đường khác thì bấm **Nhập khoá** trên thanh rồi dán vào hoặc chọn file.

> [!TIP]
> Muốn thử một mình, hãy mở cuộc chat với chính bạn (*Notes to self*) và bật mã hoá. Ở đó không cần khoá của ai khác.

### 3. Bật mã hoá và gửi tin

Gạt công tắc trên thanh sang **Bật**. Ô soạn tin của Teams được thay bằng ô có khung xanh: gõ vào đó rồi nhấn **Enter** để gửi, **Shift+Enter** để xuống dòng.

![Thanh mã hoá đang bật, bên dưới là ô soạn tin có khung xanh và nút Gửi](docs/images/o-soan-tin.png)

- Mỗi cuộc chat có công tắc riêng. Cuộc chat nào không bật thì dùng như bình thường.
- Khi đang bật, extension chặn những cách làm lộ chữ gốc cho Teams: gửi từ ô của Teams, hẹn giờ gửi và sửa tin.
- **Không chắc thì không gửi.** Thiếu khoá, vừa đổi cuộc chat hay đang đính kèm tệp thì tin trong ô khung xanh được giữ lại, kèm lý do.

> [!WARNING]
> **Chỉ tin gõ trong ô khung xanh mới được mã hoá.** Nếu thanh báo không nhận ra cuộc chat hoặc không đọc được cài đặt, ô của Teams hoạt động như thường và tin gõ ở đó là **chữ thường**. Gặp vậy hãy bấm F5 trước khi gửi điều gì riêng tư.

### 4. Đọc tin

Tin mã hoá được mở tự động, kể cả khi công tắc đang tắt. Màu khung cho biết đó là loại tin nào:

<img src="docs/images/cac-khung.png" width="640" alt="Bốn loại tin: tin thường không có khung, public key khung xanh dương, tin đã mở khung xanh lá, tin không mở được khung đỏ">

| Khung | Ý nghĩa |
|---|---|
| **Xanh lá**, 🔒 Đã mã hoá | Tin được mã hoá cho bạn và đã mở được. |
| **Đỏ**, 🔒 Không giải mã được | Tin bị hỏng, hoặc được mã hoá cho khoá khác. Lý do ghi ngay trong khung. |
| **Xanh dương**, 🔑 Public key | Có người gửi public key. |
| Không có khung | Tin thường, extension không đụng vào. |

### 5. Đọc tin ở nơi không có extension

Trong app Teams trên máy tính, trên điện thoại hay trên máy lạ, tin mã hoá chỉ là một dòng dấu nhận biết và một khối code chứa phần mã. Đây là ảnh chụp trên Teams thật:

![Tin mã hoá nhìn từ nơi không có extension: dòng dấu nhận biết và khối code bắt đầu bằng E1](docs/images/khong-co-extension.png)

Chép phần mã, từ `E1{` đến hết dấu `}`: bấm nút **Copy** của khối code, hoặc nếu không thấy nút thì bấm ba lần vào dòng mã để chọn cả dòng rồi nhấn Ctrl+C. Sau đó:

- **Trên máy có extension:** mở trang cài đặt, dán vào mục **Giải mã tin đã chép** rồi bấm **Giải mã**. Không cần chọn file khoá.
- **Trên máy không có extension:** mở file `giai-ma.html`, dán phần mã, chọn file `private.pem` rồi bấm **Giải mã**. Trang này chạy ngay trên máy, không cần mạng và không gửi gì ra ngoài.

<img src="docs/images/giai-ma.png" width="480" alt="Trang giai-ma.html: ô dán phần mã, ô private key đã che chữ, và nội dung tin sau khi giải mã">

File `giai-ma.html` nằm sẵn trong file zip của extension, và tải được trong trang cài đặt. Trang này cần private key của bạn, nên chỉ mở file lấy từ nơi bạn tin.

### 6. Tuỳ chỉnh

<details>
<summary><b>Bật, tắt nhanh</b> nhiều cuộc chat từ biểu tượng của extension</summary>

Bấm biểu tượng extension trên thanh công cụ. Cửa sổ nhỏ hiện tối đa 8 cuộc chat có thay đổi gần đây nhất, mỗi cuộc chat một công tắc. Danh sách đầy đủ nằm ở mục **Cuộc chat đã lưu** trong trang cài đặt.

<img src="docs/images/popup.png" width="330" alt="Cửa sổ nhỏ của extension với công tắc cho từng cuộc chat">

</details>

<details>
<summary><b>Chat nhóm:</b> thêm khoá của từng thành viên</summary>

- Mỗi thành viên gửi public key vào nhóm, bạn bấm **Thêm khoá này** trên từng thẻ khoá. Mỗi cuộc chat lưu được tối đa 20 khoá.
- Thanh mã hoá ghi số khoá đang dùng. Thành viên chưa có khoá trong danh sách của bạn sẽ không đọc được tin bạn gửi.

</details>

<details>
<summary><b>Đổi khoá:</b> vẫn đọc được tin cũ</summary>

- Khi bạn tạo hoặc nhập khoá mới, khoá đang dùng chuyển xuống mục **Khoá cũ** và vẫn mở được tin cũ.
- Nhớ gửi public key mới cho mọi người, vì họ vẫn đang mã hoá cho khoá cũ.
- Nút **Sao lưu private key** chỉ lưu khoá đang dùng. Mỗi khoá cũ có nút **Sao lưu** riêng.

</details>

<details>
<summary><b>Gửi phần mã trong khối code:</b> nên để bật</summary>

Khối code giúp chép phần mã dễ hơn ở nơi không có extension. Chỉ tắt khi tin bạn gửi luôn đến nơi mà không có phần mã đọc được. Tắt đi thì tin vẫn được mã hoá.

</details>

## Khi có trục trặc

| Hiện tượng | Cách xử lý |
|---|---|
| Không thấy thanh mã hoá trên ô soạn tin | Bấm **F5** ở tab Teams và kiểm tra lại địa chỉ trang. Chưa thấy thanh thì tin gửi đi là **chữ thường**. |
| `Bạn chưa có khoá để mã hoá` | Bấm **Thiết lập khoá** trên thanh, rồi tạo hoặc nhập khoá. |
| `Cuộc chat mới: hãy gửi tin đầu tiên như bình thường` | Teams chỉ tạo cuộc chat sau tin đầu tiên. Gửi một câu chào, rồi mới bật mã hoá. |
| `Tin này được mã hoá cho khoá khác` | Người gửi đang dùng public key cũ của bạn, hoặc của người khác: gửi lại public key cho họ. Còn file private key cũ thì sao lưu khoá đang dùng, nhập file cũ, rồi **nhập lại khoá đang dùng**, vì khoá nhập sau cùng là khoá được dùng. |
| `Khoá này khác với khoá đang lưu` | Người kia đã đổi khoá, hoặc có người giả làm họ. Gọi điện so dấu vân tay. Khớp thì bấm **Dùng khoá này cho cuộc chat này**, rồi bấm **Thay khoá đang lưu** để xác nhận. |
| `Teams chưa nhận lệnh gửi` | Nội dung vẫn còn trong ô khung xanh, bấm gửi lại. |
| `không rõ tin đã đi chưa` | Trang Teams thay đổi đúng lúc tin đang gửi. Xem lại cuộc chat trước khi gửi lần nữa, để tránh gửi trùng. |
| `Ô soạn tin của Teams đang có tệp hoặc ảnh` | Tắt mã hoá, gỡ tệp ra khỏi ô của Teams, rồi bật lại. |
| `extension không đọc được phần mã` | Cập nhật extension. Nếu tin **bạn** gửi luôn bị như vậy, hãy tắt **Gửi phần mã trong khối code** trong trang cài đặt. |
| Người kia thấy ký tự lạ dù đã cài extension | Họ đang dùng bản 1.0.x, hãy gửi họ bản mới. |

Vẫn không chạy thì mở một cuộc chat đang có tin nhắn, bấm **Khoá** (hoặc **Nhập khoá**, **Kiểm tra**) trên thanh, rồi bấm **Kiểm tra tương thích với Teams**. Dòng có dấu ✗ là phần Microsoft có thể đã đổi.

<img src="docs/images/kiem-tra.png" width="490" alt="Kết quả kiểm tra tương thích với Teams, mọi dòng đều có dấu tích">

Bấm **Sao chép kết quả** rồi mở một [Issue](https://github.com/VHAE04/Team-Chat-E2EE/issues). Kết quả này không chứa tên hay nội dung chat. **Đừng dán private key hay tin nhắn thật vào Issue**, và nhớ che tên người trong ảnh chụp màn hình.

## Bảo mật và quyền riêng tư

| Thành phần | Cách làm |
|---|---|
| Nội dung tin | AES-256-GCM, mỗi tin một khoá và nonce ngẫu nhiên |
| Khoá của tin | Bọc riêng cho từng người nhận bằng RSA-OAEP SHA-256 |
| Khoá RSA | Tạo mới 2048, 3072 (mặc định) hoặc 4096 bit |
| Thư viện mật mã | Web Crypto có sẵn trong trình duyệt |

- Extension chỉ xin quyền `storage` và chỉ chạy trên `teams.cloud.microsoft`, `teams.live.com`.
- Không gửi dữ liệu đi đâu: không có máy chủ riêng, trong mã nguồn không có lệnh gọi mạng nào.
- Khoá, danh sách cuộc chat và cài đặt chỉ nằm trên máy bạn. Phần chạy trên trang Teams không đọc được private key.
- Chữ bạn đang gõ nằm trong ô riêng của extension, không vào ô soạn hay bản nháp của Teams.

## Giới hạn cần biết

- **Private key không có mật khẩu bảo vệ.** Ai mở được hồ sơ Chrome của bạn thì lấy được khoá.
- **Tin không được ký.** Khung xanh lá nghĩa là tin được mã hoá cho bạn, còn ai gửi thì vẫn dựa vào tài khoản Teams.
- **Không có forward secrecy.** Lộ private key là lộ mọi tin đã mã hoá cho khoá đó.
- **Chữ gốc vẫn hiện trên trang Teams để bạn đọc**, nên về kỹ thuật, mã chạy trong trang đó, kể cả của chính Teams hay của extension khác, có thể đọc được. Extension bảo vệ tin trên đường gửi và trên máy chủ, không bảo vệ trước một trang Teams cố tình đọc màn hình.
- Trong cuộc chat đang bật mã hoá, bạn không đính kèm tệp, sửa tin hay trả lời kèm trích dẫn tin mã hoá được. Tin quá dài thì phải chia nhỏ.
- Extension đọc trực tiếp trang Teams nên Microsoft đổi giao diện thì có thể phải cập nhật. Khi thanh mã hoá biến mất hoặc báo không nhận ra cuộc chat, hãy coi như extension đang không hoạt động.
- Bộ kiểm thử tự động chạy trên trang Teams giả lập, không chạy trên tài khoản thật.
- Dự án chưa được bên độc lập kiểm định bảo mật. Hãy cân nhắc trước khi dùng cho thông tin quan trọng, và tuân thủ quy định của tổ chức bạn về việc mã hoá tin nhắn.

## Cập nhật lên bản mới

1. Tải file zip mới ở [Releases](https://github.com/VHAE04/Team-Chat-E2EE/releases/latest) rồi giải nén vào một thư mục mới.
2. Vào `chrome://extensions`, bấm **Load unpacked** và chọn thư mục mới. Chrome thay bản cũ bằng bản mới và giữ nguyên khoá.
3. Bấm **F5** ở tab Teams.

Mọi người trong cuộc chat nên dùng cùng một bản. Bản 1.1.x đọc được tin của bản 1.0.x, nhưng bản 1.0.x không đọc được tin của bản 1.1.x.

**Chuyển sang máy khác:**

1. Trên máy cũ, sao lưu private key và từng khoá trong mục **Khoá cũ**.
2. Trên máy mới, cài extension rồi nhập các khoá cũ trước, khoá đang dùng **sau cùng**, vì khoá nhập sau cùng là khoá được dùng.
3. Mở lại từng cuộc chat, tìm tin có public key của người kia, bấm **Dùng khoá này cho cuộc chat này** (trong nhóm: **Thêm khoá này**), rồi gạt công tắc sang **Bật**. Public key của người khác và công tắc không nằm trong file sao lưu.

## Dành cho người phát triển

Cần Node.js 22 (từ 22.22.2) hoặc 24 (từ 24.15).

```bash
npm install
npm run build        # tạo dist/, chọn thư mục này khi bấm Load unpacked
npm run dev          # tự build lại khi sửa mã
npm test             # test đơn vị
npm run typecheck
npm run test:e2e     # chạy extension trong Chromium với trang Teams giả lập
npm run package      # đóng gói vào release/, cần có lệnh zip
```

Test E2E cần Chromium do Playwright tải về, hoặc đường dẫn trong biến `CHROMIUM_PATH`.

Cấu trúc mã nguồn, định dạng tin và cách sửa khi Teams đổi giao diện: [docs/KIEN-TRUC.md](docs/KIEN-TRUC.md). Những gì đã biết về trang Teams: [docs/teams-dom.md](docs/teams-dom.md).

## Ghi chú

Ảnh minh hoạ chụp trên trang Teams giả lập, mọi tên, khoá và tin nhắn trong ảnh đều là bịa. Riêng ảnh tin chưa giải mã ở mục 5 chụp trên Teams thật, đã che phần nhận dạng khoá. Đây là dự án độc lập, không do Microsoft phát hành hay bảo trợ. Microsoft Teams là nhãn hiệu của Microsoft.
