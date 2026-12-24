import { describe, expect, it } from 'vitest';
import { resolveCaller, type Sender } from '../../../src/background/access';

const ID = 'abcdefghijklmnopabcdefghijklmnop';
const OWN = `chrome-extension://${ID}`;
const WORK = 'https://teams.cloud.microsoft';
const PERSONAL = 'https://teams.live.com';
const tab = { id: 1 } as chrome.tabs.Tab;
const on = (origin: string): Sender => ({ id: ID, url: `${origin}/v2/`, origin, frameId: 0, tab });

describe('resolveCaller', () => {
  it.each<[string, Sender]>([
    ['the popup', { id: ID, url: `${OWN}/popup.html`, origin: OWN }],
    ['the options page in a tab', { id: ID, url: `${OWN}/options.html`, origin: OWN, frameId: 0, tab }],
    ['a page without an origin', { id: ID, url: `${OWN}/options.html` }],
  ])('accepts %s as the extension', (_name, sender) => {
    expect(resolveCaller(sender, ID)).toBe('extension');
  });

  it.each([WORK, PERSONAL])('accepts the top frame of %s', (origin) => {
    expect(resolveCaller(on(origin), ID)).toBe('teams');
    expect(resolveCaller({ ...on(origin), origin: undefined }, ID)).toBe('teams');
  });

  it.each([
    'https://teams.live.com.evil.com',
    'https://evil-teams.live.com',
    'https://live.com',
    'https://www.teams.live.com',
    'https://teams.live.com:8443',
    'https://teams.live.com.',
    'http://teams.live.com',
    'https://evil-teams.cloud.microsoft',
    'https://teams.microsoft.com',
    'null',
    '',
  ])('refuses the origin %j', (origin) => {
    expect(resolveCaller(on(origin), ID)).toBeNull();
    expect(resolveCaller({ ...on(WORK), origin }, ID)).toBeNull();
  });

  describe.each([WORK, PERSONAL])('on %s', (origin) => {
    const teams = on(origin);
    it.each<[string, Sender]>([
      ['another extension', { ...teams, id: 'ponmlkjihgfedcbaponmlkjihgfedcba' }],
      ['another extension with our url', { id: 'other', url: `${OWN}/options.html`, origin: OWN }],
      ['a sender without an id', { ...teams, id: undefined }],
      ['a frame inside Teams', { ...teams, frameId: 3 }],
      ['a sender without a frame', { ...teams, frameId: undefined }],
      ['a sender without a tab', { ...teams, tab: undefined }],
      ['a sandboxed page', { ...teams, origin: 'null' }],
      ['another site', { ...teams, url: 'https://example.com/', origin: 'https://example.com' }],
      ['a look-alike host', { ...teams, url: `${origin}.evil.com/`, origin: `${origin}.evil.com` }],
      ['a look-alike host without an origin', { ...teams, url: `${origin}.evil.com/`, origin: undefined }],
      ['a look-alike user name', { ...teams, url: `${origin}@evil.com/`, origin: undefined }],
      ['a subdomain', { ...teams, origin: origin.replace('//', '//a.') }],
      ['plain http', { ...teams, origin: origin.replace('https', 'http') }],
      ['another port', { ...teams, origin: `${origin}:8443` }],
      ['a Teams url in a page of another origin', { ...teams, origin: 'https://evil.com' }],
      ['a broken url', { ...teams, url: 'nonsense', origin: undefined }],
    ])('refuses %s', (_name, sender) => {
      expect(resolveCaller(sender, ID)).toBeNull();
    });
  });

  it.each<[string, Sender]>([
    ['an extension id that only starts like ours', { id: ID, url: `${OWN}x/options.html` }],
    ['our url with another origin', { id: ID, url: `${OWN}/options.html`, origin: 'https://evil.com' }],
    ['no url and no origin', { ...on(WORK), url: undefined, origin: undefined }],
  ])('refuses %s', (_name, sender) => {
    expect(resolveCaller(sender, ID)).toBeNull();
  });

  it('refuses everything when the own id is not known', () => {
    expect(resolveCaller({ ...on(WORK), id: '' }, '')).toBeNull();
  });
});
