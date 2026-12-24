import { TEAMS_ORIGINS } from '../shared/constants';

/** Who is asking: a page of this extension, or its content script on Teams. */
export type Caller = 'extension' | 'teams';

export type Sender = Pick<chrome.runtime.MessageSender, 'id' | 'url' | 'origin' | 'frameId' | 'tab'>;

function originOf(url: string | undefined): string | null {
  try {
    return url === undefined ? null : new URL(url).origin;
  } catch {
    return null;
  }
}

/** Decides from what the browser says about the sender, never from the message. Null means refused. */
export function resolveCaller(sender: Sender, extensionId: string): Caller | null {
  if (!extensionId || sender.id !== extensionId) return null;

  const extensionOrigin = `chrome-extension://${extensionId}`;
  if (sender.url?.startsWith(`${extensionOrigin}/`)) {
    return sender.origin === undefined || sender.origin === extensionOrigin ? 'extension' : null;
  }

  // An opaque origin arrives as the text "null" and must not fall back to the url.
  const origin = sender.origin ?? originOf(sender.url);
  return sender.tab && sender.frameId === 0 && origin !== null && TEAMS_ORIGINS.includes(origin) ? 'teams' : null;
}
