/**
 * Every selector for Teams' own markup, in one place, because this is what breaks when Microsoft
 * changes the page. docs/teams-dom.md says where each one comes from.
 */
export const SEL = {
  /** Area at the bottom of a chat; our bar goes in here, before `footer`. */
  footerArea: '[data-tid="message-pane-footer"]',
  /** Teams' whole box with its buttons. */
  footer: '[data-tid="chat-pane-compose-message-footer"]',
  /** CKEditor 5 editable. */
  editor: '[data-tid="ckeditor"], [contenteditable="true"][role="textbox"]',
  /**
   * "newMessageCommands-send" on a fresh page, "sendMessageCommands-send" later. The second part is
   * a precaution: a chat beside a call has been seen with another name for it.
   */
  sendButton: 'button[data-tid$="MessageCommands-send"], button[data-tid$="-send"][data-track-thread-id]',
  /** Present only while files are attached to the message being written. */
  attachment:
    '[data-tid="file-well"] [role="group"], [data-tid^="file-chiclet-"]:not([data-tid="file-chiclet-close"]), [data-tid="file-preview-root"]',

  /** Its id is "chat-header-<thread id>". */
  chatHeader: '[id^="chat-header-"]',
  /** Its value is the thread id. */
  chatTab: '[data-tid="tab-item-com.microsoft.chattabs.chat"]',
  chatTitle: '[data-tid="chat-title"]',

  /** Suggestion list for @mentions: Enter picks a name while it is open. */
  mentionPopup: '[data-tid="AutocompletePopup-Mentions"], #autocomplete-picker-list',

  /** The scrolling list of messages. */
  messageList: '[data-tid="message-pane-list-viewport"]',
  /** Text of one message. */
  messageContent: '[data-message-content], [id^="content-"]',
  /** The name of a code block's language. The box around the code itself may have such a data-tid as well. */
  codeBlockLabel: '[data-tid^="code-block"]',
  /** The bubble around it. */
  messageBubble:
    '[data-tid="chat-pane-message"], [data-tid="channel-pane-message"], [data-tid="channel-replies-pane-message"]',
  /** A message quoted inside another one; its text does not belong to the outer message. */
  quotedMessage:
    '[data-tid="quoted-reply-card"], [data-message-object], [itemtype*="schema.skype.com/Reply"]',
  /** Around a message the user sent. */
  ownMessage: '.fui-ChatMyMessage',
} as const;

/** On the send button: thread id of the chat the box belongs to. */
export const THREAD_ID_ATTR = 'data-track-thread-id';
export const CHAT_HEADER_ID_PREFIX = 'chat-header-';
