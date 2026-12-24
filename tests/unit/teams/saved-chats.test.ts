import { describe, expect, it, vi } from 'vitest';
import type { ConversationStatus, SettingsView, TeamsPage } from '../../../src/content/contracts';
import { withSavedChats } from '../../../src/content/teams/saved-chats';
import { titleId } from '../../../src/content/teams/title-id';
import type { ConversationSettings } from '../../../src/shared/types';

const BOB = '19:a_b@unq.gbl.spaces';
const TEAM = '19:team@thread.v2';

function chat(id: string, title: string, enabled = true): ConversationSettings {
  return { id, title, enabled, recipients: [], updatedAt: 1 };
}

function statusWith(status: ConversationStatus, saved: ConversationSettings[]): ConversationStatus {
  const titled = vi.fn((title: string) => saved.filter((item) => titleId(item.title) === titleId(title)));
  const page = { conversation: () => status } as unknown as TeamsPage;
  return withSavedChats(page, { titled } as unknown as SettingsView).conversation();
}

const named = (title: string): ConversationStatus => ({ kind: 'ready', id: titleId(title), title, type: 'direct' });

describe('withSavedChats', () => {
  it('takes the one saved chat of that name for the open one, with its real id and type', () => {
    expect(statusWith(named('Bob'), [chat(BOB, 'Bob'), chat(TEAM, 'Nhóm')])).toEqual({
      kind: 'ready', id: BOB, title: 'Bob', type: 'direct',
    });
    expect(statusWith(named('nhóm'), [chat(TEAM, 'Nhóm')])).toMatchObject({ id: TEAM, type: 'group' });
  });

  it('does not guess between saved chats of the same name', () => {
    const [first, second] = [chat(BOB, 'An'), chat('19:c_d@unq.gbl.spaces', 'An', false)];
    expect(statusWith(named('An'), [first, second])).toEqual({ kind: 'switching', ids: [first.id, second.id] });
  });

  it('leaves alone what the page is sure of, and names nobody has saved', () => {
    const byId: ConversationStatus = { kind: 'ready', id: '19:x@thread.v2', title: 'Bob', type: 'group' };
    expect(statusWith(byId, [chat(BOB, 'Bob')])).toBe(byId);
    const unsaved = named('Carol');
    expect(statusWith(unsaved, [chat(BOB, 'Bob')])).toBe(unsaved);
    for (const status of [{ kind: 'preview' }, { kind: 'unknown' }, { kind: 'switching', ids: ['1', '2'] }] as const) {
      expect(statusWith(status, [chat(BOB, 'Bob')])).toBe(status);
    }
  });

  it('keeps a chat that was itself saved by name', () => {
    expect(statusWith(named('Bob'), [chat(titleId('Bob'), 'Bob')])).toEqual(named('Bob'));
  });
});

describe('titleId', () => {
  it('is the same for the same name however it is written', () => {
    expect(titleId('  Nguyễn   Văn An ')).toBe(titleId('nguyễn văn an'.normalize('NFD')));
    expect(titleId('An')).not.toBe(titleId('Ân'));
  });
});
