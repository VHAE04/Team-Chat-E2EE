/** Teams for personal accounts, and addresses at which the extension has nothing to do. */
import type { Page } from 'playwright-core';
import { describe, expect, it } from 'vitest';
import { BRIDGE_REQUEST, BRIDGE_RESPONSE } from '../../src/shared/bridge';
import { TEAMS_ORIGINS } from '../../src/shared/constants';
import { encrypt, giveKey, goTo, reads, setUpChat } from './support/actions';
import { makeKey } from './support/keys';
import { useSession } from './support/session';
import { tellStory } from './support/story';

const session = useSession();
const LIVE = 'https://teams.live.com';
const EDITOR = '[data-tid="ckeditor"]';

interface Presence {
  /** Worlds of scripts of the extension in the page. */
  scripts: number;
  bridge: boolean;
  elements: number;
}

/** What of the extension there is in a page. Its scripts are there from the start, or never. */
async function presence(page: Page, extensionId: string | null): Promise<Presence> {
  const cdp = await page.context().newCDPSession(page);
  const origins: string[] = [];
  cdp.on('Runtime.executionContextCreated', ({ context }) => origins.push(context.origin));
  await cdp.send('Runtime.enable');
  await cdp.detach();
  const bridge = await page.evaluate(([request, response]) => {
    let answered = false;
    document.addEventListener(response, () => (answered = true), { once: true });
    document.dispatchEvent(new CustomEvent(request, { detail: JSON.stringify({ id: 'x', op: 'probe', target: 'x' }) }));
    return answered;
  }, [BRIDGE_REQUEST, BRIDGE_RESPONSE] as const);
  return {
    scripts: origins.filter((origin) => origin === `chrome-extension://${extensionId}`).length,
    bridge,
    elements: await page.locator('tce-bar, tce-message, tce-toast, [data-tce-frame], [data-tce-hidden]').count(),
  };
}

describe(LIVE, () => {
  it('is served like Teams for work, in a one-to-one chat of personal accounts', async () => {
    const chat = session.fake.personal('Alice', 'Bob');
    expect(chat).toMatch(/^19:uni01_[0-9a-f]{32}@thread\.v2$/);
    await tellStory(session, chat, LIVE);
  });

  it('shares keys and chats with Teams for work in the same browser', async () => {
    const { fake } = session;
    const chat = fake.personal('Alice', 'Bob');
    const alice = await session.launchUser('Alice', { origin: LIVE });
    await giveKey(alice, makeKey());
    await setUpChat(alice, { id: chat, title: 'Bob' }, [makeKey()]);
    const mid = fake.postWire(chat, 'Bob', await encrypt(alice, chat, 'đọc ở cả hai nơi'));
    for (const origin of [LIVE, TEAMS_ORIGINS[0]]) {
      await alice.page.goto(`${origin}/`);
      await goTo(alice, chat, 'on');
      await reads(alice, mid, 'đọc ở cả hai nơi');
    }
  });
});

describe('a page at another address', () => {
  it('gets nothing from the extension', async () => {
    const { fake } = session;
    const chat = fake.direct('Alice', 'Bob');
    const alice = await session.launchUser('Alice');
    const { page } = alice;
    await giveKey(alice, makeKey());
    await setUpChat(alice, { id: chat, title: 'Bob' }, [makeKey()]);
    const wire = await encrypt(alice, chat, 'tin mật');
    const mid = fake.postWire(chat, 'Bob', wire);
    for (const origin of TEAMS_ORIGINS) {
      await page.goto(`${origin}/`);
      await goTo(alice, chat, 'on');
      await reads(alice, mid, 'tin mật');
      expect(await presence(page, alice.extensionId), origin).toMatchObject({ scripts: 1, bridge: true });
    }

    const others = ['https://teams.microsoft.com', 'https://live.com', 'https://www.teams.live.com', 'https://teams.live.com.example.org'];
    for (const origin of others) {
      fake.origins.add(origin);
      await page.goto(`${origin}/`);
      await page.waitForSelector(EDITOR);
      await alice.openChat(chat);
      expect(await alice.bubble(mid).innerText(), origin).toContain(wire.split('\n')[1]);
      expect(await presence(page, alice.extensionId), origin).toEqual({ scripts: 0, bridge: false, elements: 0 });
    }
    // Nothing protects this page: what is typed there leaves as it is.
    await alice.typeInTeams('chữ thường');
    await page.keyboard.press('Enter');
    await expect.poll(() => fake.texts(chat).at(-1)).toBe('chữ thường');
  });
});
