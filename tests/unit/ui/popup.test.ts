// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { AppError, describeError } from '../../../src/shared/errors';
import type { ConversationSettings } from '../../../src/shared/types';
import { startPopup } from '../../../src/ui/popup/page';
import {
  click, conversation, count, deferred, fakeBackground, fullStore, get, identity, openPage, settle, text, type Store,
} from './support';

async function start(store: Partial<Store> = {}, overrides: Parameters<typeof fakeBackground>[1] = {}) {
  const full = fullStore(store);
  const background = fakeBackground(full, overrides);
  await startPopup(background);
  return { background, store: full };
}

beforeEach(() => openPage('popup'));

describe('popup', () => {
  it('points to the settings when there is no key', async () => {
    await start();
    expect(text('popup-identity')).toBe('Bạn chưa có khoá.');
    expect(text('popup-open-options')).toBe('Tạo hoặc nhập khoá');
    expect(get('conversation-empty').hidden).toBe(false);
  });

  it('shows the short fingerprint', async () => {
    const { background, store } = await start({ identity: identity() });
    expect(text('popup-identity')).toBe('Khoá của bạn: 30F2 32A2');
    store.identity = null;
    background.stateChanged();
    await settle();
    expect(text('popup-identity')).toBe('Bạn chưa có khoá.');
  });

  it('does not say that the key is missing when the data cannot be read', async () => {
    const { background } = await start(
      {},
      {
        'state.get': () => {
          throw new AppError('INTERNAL');
        },
      },
    );
    expect(text('popup-identity')).toBe(describeError('INTERNAL'));
    expect(get('conversation-empty').hidden).toBe(true);
    click('popup-open-options');
    expect(background.calls('options.open')).toEqual([{}]);
  });

  it('reports when the settings cannot be opened', async () => {
    await start(
      {},
      {
        'options.open': () => {
          throw new AppError('EXTENSION_RELOADED');
        },
      },
    );
    click('popup-open-options');
    await settle();
    expect(text('status')).toBe(describeError('EXTENSION_RELOADED'));
  });

  it('lists the eight chats that changed last', async () => {
    const conversations = Array.from({ length: 10 }, (_, index) => conversation(String(index), { updatedAt: (index * 7) % 10 }));
    await start({ conversations });
    const ids = Array.from({ length: count('conversation-toggle') }, (_, index) => get('conversation-toggle', index).dataset.key);
    // updatedAt is 0 for chat 0 and 1 for chat 3.
    expect(ids).toEqual(['1', '2', '4', '5', '6', '7', '8', '9']);
  });

  it('shows names as text, never as HTML', async () => {
    const title = '<img src=x onerror="alert(1)">';
    await start({ conversations: [conversation('1', { title })] });
    expect(text('conversation-list')).toContain(title);
    expect(get('conversation-list').querySelector('img')).toBeNull();
  });

  it('switches a chat once, however often it is clicked meanwhile', async () => {
    const running = deferred<ConversationSettings>();
    const { background } = await start(
      { conversations: [conversation('1', { enabled: true })] },
      { 'conversation.setEnabled': () => running.promise },
    );
    click('conversation-toggle');
    click('conversation-toggle');
    get('conversation-toggle').dispatchEvent(new MouseEvent('click'));
    running.resolve(conversation('1'));
    await settle();
    expect(background.calls('conversation.setEnabled')).toEqual([
      { conversation: { id: '1', title: 'Chat 1' }, enabled: false },
    ]);
    expect(text('status')).toContain('Đã tắt mã hoá');
  });

  it('leaves the switch as it was when the change is refused', async () => {
    await start(
      { conversations: [conversation('1')] },
      {
        'conversation.setEnabled': () => {
          throw new AppError('NO_IDENTITY');
        },
      },
    );
    click('conversation-toggle');
    await settle();
    expect(get('conversation-toggle').getAttribute('aria-checked')).toBe('false');
    expect(text('status')).toBe(describeError('NO_IDENTITY'));
  });
});
