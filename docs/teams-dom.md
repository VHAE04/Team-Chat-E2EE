# DOM của Teams web mà extension dựa vào

Mọi selector nằm ở `src/content/teams/selectors.ts`. Khi Microsoft đổi giao diện, sửa ở đó trước.

Các dữ kiện dưới đây lấy từ bản chụp cấu trúc trang của những dự án mã nguồn mở (tháng 6 đến 12/2026).
Chúng **chưa được kiểm lại trên tài khoản Teams của bạn**; nút "Kiểm tra" trong bảng khoá của extension làm việc đó.

## Khung chat đang mở

```
[id="chat-header-<thread id>"]                       header; id của phần tử chứa thread id
  h2[data-tid="chat-title"]                          tên người hoặc tên nhóm
  button[data-tid="tab-item-com.microsoft.chattabs.chat"][value="<thread id>"]
[data-tid="message-pane-body"]
  [data-tid="message-pane-list-viewport"]            vùng cuộn
    [data-tid="message-pane-list-runway"]#chat-pane-list
      [data-tid="chat-pane-item"]                    một dòng: tin nhắn hoặc vạch ngày
[data-tid="message-pane-footer"]
  [data-tid="chat-pane-compose-message-footer"]      cả ô soạn tin
```

`https://teams.live.com` (Teams cá nhân) là cùng một ứng dụng, ở `/v2/`. Chat 1:1 ở đó, và chat giữa tài khoản công ty với tài khoản cá nhân,
có thread id `19:uni01_<...>@thread.v2`, dù đuôi giống của nhóm.

Thread id: `19:<guid>_<guid>@unq.gbl.spaces` (1:1), `19:...@thread.v2` (nhóm), `19:meeting_...@thread.v2` (họp),
`19:...@thread.tacv2` (kênh), `48:notes` (chat với chính mình), `19:preview-<guid>` (chat mới chưa tạo; đổi id sau tin đầu tiên).
URL không chứa thread id. `document.title` là `Chat | <tên> | Microsoft Teams`, có thể có tiền tố `(3) `.

## Một tin nhắn

```
[data-tid="chat-pane-item"]
  .fui-ChatMessage  (tin của người khác)  hoặc  .fui-ChatMyMessage  (tin của mình)
    [data-tid="message-author-name"]#author-<mid>
    time#timestamp-<mid>[datetime]
    [data-tid="chat-pane-message"][data-mid="<mid>"]#message-body-<mid>   bong bóng
      button[data-tid="message-actions-menu-hidden-button"]
      #content-<mid>[data-message-content]                                nội dung
        (đôi khi có thêm một lớp div[data-ask-copilot-content])
        div[role="group"][data-message-object] > [data-tid="quoted-reply-card"]   tin được trích dẫn, nếu có
        p ...                                                              chữ của tin
      .fui-ChatMyMessage__reactions
```

Danh sách tin là danh sách ảo: tin ra khỏi màn hình bị gỡ khỏi DOM rồi dựng lại khi cuộn về. Trang dùng React.

## Ô soạn tin (chụp ngày 10/12/2026, `teams.cloud.microsoft`)

```
[data-tid="chat-pane-compose-message-footer"]
  [data-tid="simplified-formatting-toolbar"]         có newMessageCommands-Bold... khi thanh định dạng đang mở
  [data-tid="compose-editor-viewport"]
    div[data-tid="ckeditor"][role="textbox"][contenteditable="true"]      CKEditor 5
    editor-critique-card, editor-undo-card, editor-aria-handler           Microsoft Editor
  [data-tid="file-well"]                             chỉ có khi đang đính kèm tệp
  [data-tid="simplified-compose-bottom-toolbar"]
    button[data-tid="newMessageCommands-FilePicker"]
    div[role="toolbar"][aria-label="Send"] > button[data-tid="newMessageCommands-send"]
```

- Nút gửi tên là `newMessageCommands-send` khi trang vừa mở, về sau là `sendMessageCommands-send`.
- Nút gửi mang `data-track-thread-id="<thread id>"` của cuộc chat chứa ô soạn tin (đã thấy trên bản desktop, vốn chạy cùng mã web).
- Sửa DOM trực tiếp bị CKEditor hoàn tác. Phải ghi qua `element.ckeditorInstance`, chỉ với tới được từ thế giới JS của trang.
- Khi trang vừa mở, Teams có thể bỏ qua cú bấm gửi đầu tiên cho tới khi đồng bộ xong bản nháp. Gửi xong thì ô soạn tin trống.
- Danh sách gợi ý @mention: `[data-tid="AutocompletePopup-Mentions"]` hoặc `#autocomplete-picker-list`.

## Khối code

Trong ô soạn, dán HTML có `<pre><code>` thì Teams web tự đổi thành khối code của nó:

```
<pre class="language-x skipProofing" itemid="codeBlockEditor-<uuid>" spellcheck="false"><code>chữ, xuống dòng bằng <br></code></pre>
```

Trong tin đã gửi: `<pre class="language-plaintext" itemid="codeBlockEditor-<uuid>"><code>…</code></pre>`, có khi đứng sau một
`<p itemtype="http://schema.skype.com/CodeBlockEditor" id="codeBlockEditor-<uuid>">` rỗng. Khi hiển thị, tên ngôn ngữ nằm trong
`[data-tid="code-block-editor-deserialized-language"]`, và có nút Copy. **Chưa biết** các thẻ bao quanh trên trang thật, nên `reader` không dựa
vào chúng.

## Nguồn

- [bftelman/skills, PR 3](https://github.com/bftelman/skills/pull/3): ghi nội dung và gửi tin qua `ckeditorInstance`, kiểm ngày 26/10/2026.
- [sblattj/whosaid, issue 285](https://github.com/sblattj/whosaid/issues/285): bản chụp ô soạn tin, `data-track-thread-id`, tệp đính kèm.
- [willywiraa/teams-chat-scraper](https://github.com/willywiraa/teams-chat-scraper): thread id trong header, cấu trúc tin nhắn.
- [david8128/teams-transcript-copier](https://github.com/david8128/teams-transcript-copier): một trang tin nhắn đã lưu.
- [danieldaeschle/rusty-teams, PR 145](https://github.com/danieldaeschle/rusty-teams/pull/145): HTML của khối code trong tin, nút Copy trên bản desktop.
- [danieldaeschle/rusty-teams, issue 565](https://github.com/danieldaeschle/rusty-teams/issues/565) và [RandyNorthrup/ost, PR 68](https://github.com/RandyNorthrup/ost/pull/68): thread id của tài khoản cá nhân.
- [skylord123, gist](https://gist.github.com/skylord123/10c09eb8a4cf8b1244de6b13e07d4c67): khối code trong tin đã hiển thị.
