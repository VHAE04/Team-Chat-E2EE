import type { ConversationStatus, SettingsView, TeamsPage } from '../contracts';
import { typeOf } from './page';
import { isTitleId } from './title-id';

/**
 * Recognizes a saved chat by its name when Teams shows no id: for a moment while a chat opens, or
 * for good after Microsoft changes the page. Without this a protected chat would look like a new,
 * unprotected one. A wrong guess between two people of the same name leaks nothing: the message is
 * then encrypted for somebody who is not in the chat.
 */
export function withSavedChats(page: TeamsPage, settings: SettingsView): TeamsPage {
  function conversation(): ConversationStatus {
    const status = page.conversation();
    if (status.kind !== 'ready' || !isTitleId(status.id)) return status;
    const [saved, ...others] = settings.titled(status.title);
    if (!saved) return status;
    if (others.length === 0) return { ...status, id: saved.id, type: isTitleId(saved.id) ? status.type : typeOf(saved.id) };
    // Nothing says which of them is open. As "switching" the box is blocked if any is protected.
    return { kind: 'switching', ids: [saved, ...others].map((chat) => chat.id) };
  }
  return { ...page, conversation };
}
