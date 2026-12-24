/** What the stand-in page and the fake server say to each other. */
export type MockChatType = 'direct' | 'group' | 'self' | 'preview';

export interface MockChat {
  id: string;
  title: string;
  type: MockChatType;
}

export interface MockMessage {
  mid: string;
  author: string;
  mine: boolean;
  /** Body as Teams stores it: HTML made by the sender's editor. */
  html: string;
  edited: boolean;
  time: string;
  files: string[];
  quote: { author: string; text: string } | null;
  /** Teams sometimes puts one more div around the text. */
  copilotLayer: boolean;
}

export interface MockState {
  version: number;
  me: string;
  chats: MockChat[];
  messages: Record<string, MockMessage[]>;
  drafts: Record<string, string>;
  /** Temporary id of a new chat, and the id it got with its first message. */
  aliases: Record<string, string>;
}

export interface MessagePost {
  chatId: string;
  html: string;
  files: string[];
}

export interface DraftPost {
  chatId: string;
  html: string;
}

const CODE_BLOCK = /<pre[^>]*><code[^>]*>([\s\S]*?)<\/code><\/pre>/g;

/** A code block as Teams stores it in a message. `code` is HTML already. */
export function storedCodeBlock(code: string, uuid: string): string {
  const id = `codeBlockEditor-${uuid}`;
  return `<p itemtype="http://schema.skype.com/CodeBlockEditor" id="${id}"></p><pre class="language-plaintext" itemid="${id}"><code>${code}</code></pre>`;
}

/** What Teams makes of its editor's HTML when it sends it. */
export function toStoredHtml(html: string, newId: () => string): string {
  return html.replace(CODE_BLOCK, (_, code: string) => storedCodeBlock(code, newId()));
}

/** Something the page's own scripts could observe on window, as a script of Teams could. */
export interface SeenEvent {
  type: string;
  target: string;
  text: string;
}

export interface MockHooks {
  /** Unmounts every message, waits for a frame, mounts them again. */
  remount(): Promise<void>;
  seen: SeenEvent[];
  /** Clicks on the send button that did nothing. */
  ignoredClicks: number;
}

/** CKEditor's API on the editable element, as far as the tests use it. */
export interface EditorElement extends HTMLElement {
  ckeditorInstance: { getData(): string; setData(html: string): void; editing: { view: { focus(): void } } };
}
