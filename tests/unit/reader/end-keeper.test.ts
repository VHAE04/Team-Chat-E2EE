// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEndKeeper } from '../../../src/content/reader/end-keeper';

/** A list 100 px high with a scroll position that behaves like a browser's; jsdom has no layout. */
function scrollingList(height: number) {
  const list = document.createElement('div');
  list.setAttribute('data-tid', 'message-pane-list-viewport');
  const content = list.appendChild(document.createElement('div'));
  document.body.append(list);
  const state = { height, top: 0, measured: 0 };
  const clamp = (top: number) => Math.max(0, Math.min(top, state.height - 100));
  Object.defineProperties(list, {
    clientHeight: { get: () => 100 },
    scrollHeight: {
      get: () => {
        state.measured++;
        return state.height;
      },
    },
    scrollTop: { get: () => state.top, set: (top: number) => (state.top = clamp(top)) },
  });
  return {
    content,
    state,
    resize(next: number) {
      state.height = next;
      state.top = clamp(state.top);
    },
    scrollTo: (top: number) => (state.top = clamp(top)),
    hidden: () => state.height - state.top - 100,
  };
}

const frames = (count = 1) => vi.advanceTimersByTime(16 * count);

describe('the end of the list', () => {
  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'setTimeout', 'clearTimeout', 'Date'],
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    document.body.replaceChildren();
  });

  it('stays in view when a message shrinks and grows again', () => {
    const list = scrollingList(1000);
    list.scrollTo(900);
    const keep = createEndKeeper();
    keep(list.content);
    list.resize(600);
    frames();
    expect(list.hidden()).toBe(0);
    keep(list.content);
    list.resize(1100);
    frames();
    expect(list.hidden()).toBe(0);
  });

  it('stays in view when both happen before the next frame and the height ends up the same', () => {
    const list = scrollingList(1000);
    list.scrollTo(900);
    const keep = createEndKeeper();
    keep(list.content);
    frames(3);
    keep(list.content);
    list.resize(920);
    keep(list.content);
    list.resize(1000);
    frames();
    expect(list.hidden()).toBe(0);
  });

  it('stays in view when the list corrects the height of its rows afterwards', () => {
    const list = scrollingList(1000);
    list.scrollTo(900);
    createEndKeeper()(list.content);
    list.resize(500);
    frames(4);
    list.resize(1070);
    frames();
    expect(list.hidden()).toBe(0);
  });

  it('is left as soon as the user scrolls up, and not returned to', () => {
    const list = scrollingList(1000);
    list.scrollTo(900);
    const keep = createEndKeeper();
    keep(list.content);
    list.resize(1200);
    frames(2);
    list.scrollTo(1040);
    frames(2);
    expect(list.state.top).toBe(1040);
    keep(list.content);
    list.resize(1300);
    frames(60);
    expect(list.state.top).toBe(1040);
  });

  it('is left also when the next message changes in the same frame as the user scrolls', () => {
    const list = scrollingList(1000);
    list.scrollTo(900);
    const keep = createEndKeeper();
    keep(list.content);
    frames(2);
    list.scrollTo(820);
    keep(list.content);
    list.resize(1300);
    frames(60);
    expect(list.state.top).toBe(820);
  });

  it('is left when Teams goes to an older message while messages are changing', () => {
    const list = scrollingList(1000);
    list.scrollTo(900);
    const keep = createEndKeeper();
    keep(list.content);
    frames(2);
    keep(list.content);
    list.resize(960);
    list.scrollTo(200);
    frames();
    keep(list.content);
    list.resize(1300);
    frames(60);
    expect(list.state.top).toBe(200);
  });

  const scrollBar = () => new MouseEvent('pointerdown', { bubbles: true });
  it.each([
    ['the wheel', () => new WheelEvent('wheel', { deltaY: -120, bubbles: true }), false],
    ['Page up', () => new KeyboardEvent('keydown', { key: 'PageUp', bubbles: true }), false],
    ['a finger', () => new Event('touchmove', { bubbles: true }), false],
    ['the scroll bar', scrollBar, true],
  ])('is left with %s although the list has not moved yet and messages go on changing', (_name, make, onList) => {
    const list = scrollingList(1000);
    list.scrollTo(900);
    const keep = createEndKeeper();
    keep(list.content);
    frames();
    (onList ? list.content.parentElement! : list.content).dispatchEvent(make());
    keep(list.content);
    list.resize(1050);
    list.scrollTo(870);
    frames(2);
    keep(list.content);
    list.resize(1100);
    frames(60);
    expect(list.state.top).toBe(870);
  });

  it.each([
    ['the wheel turned down', () => new WheelEvent('wheel', { deltaY: 120, bubbles: true })],
    ['a click on a message', scrollBar],
    ['another key', () => new KeyboardEvent('keydown', { key: 'a', bubbles: true })],
  ])('stays in view after %s', (_name, make) => {
    const list = scrollingList(1000);
    list.scrollTo(900);
    const keep = createEndKeeper();
    keep(list.content);
    list.content.dispatchEvent(make());
    list.resize(1200);
    frames();
    expect(list.hidden()).toBe(0);
  });

  it('is not gone to for a user who had scrolled up before', () => {
    const list = scrollingList(1000);
    list.scrollTo(860);
    createEndKeeper()(list.content);
    list.resize(1500);
    frames(60);
    expect(list.state.top).toBe(860);
  });

  it('is let go some time after the last change', () => {
    const list = scrollingList(1000);
    list.scrollTo(900);
    createEndKeeper()(list.content);
    frames(60);
    list.resize(1500);
    frames(60);
    expect(list.state.top).toBe(900);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([['at its end', 900], ['further up', 300]])('is measured only a few times for all the changes of a frame, in a list %s', (_name, top) => {
    const list = scrollingList(1000);
    list.scrollTo(top);
    const keep = createEndKeeper();
    for (let i = 0; i < 100; i++) keep(list.content);
    expect(list.state.measured).toBe(1);
    frames();
    list.state.measured = 0;
    for (let i = 0; i < 100; i++) keep(list.content);
    expect(list.state.measured).toBeLessThanOrEqual(3);
  });

  it('is kept in the list of the next chat too', () => {
    const [before, after] = [scrollingList(1000), scrollingList(700)];
    before.scrollTo(300);
    after.scrollTo(600);
    const keep = createEndKeeper();
    keep(before.content);
    keep(after.content);
    after.resize(900);
    frames();
    expect(after.hidden()).toBe(0);
    expect(before.state.top).toBe(300);
  });

  it('does not matter for a message outside a list', () => {
    createEndKeeper()(document.createElement('div'));
    expect(vi.getTimerCount()).toBe(0);
  });
});
