import { SEL } from '../teams/selectors';

/** How long after our last change a virtual list may still correct the height of its rows. */
const SETTLE_MS = 500;

/** Less than a line of text: our bar and Teams' box change the list's height a little as well. */
const AT_END_PX = 20;

/** The list follows the mouse wheel or a key a moment later. */
const LEAVE_ALONE_MS = 300;

const UP_KEYS: ReadonlySet<string> = new Set(['ArrowUp', 'PageUp', 'Home']);

interface Hold {
  readonly list: Element;
  /** We changed something since the last frame. */
  changed: boolean;
  until: number;
  top: number;
  height: number;
}

function hiddenBelow(list: Element): number {
  return list.scrollHeight - list.scrollTop - list.clientHeight;
}

/** What a user does to move the list up; it comes before the list has moved. */
function goesUp(event: Event): boolean {
  if (event.type === 'wheel') return (event as WheelEvent).deltaY < 0;
  if (event.type === 'keydown') {
    const { key, shiftKey } = event as KeyboardEvent;
    return UP_KEYS.has(key) || (key === ' ' && shiftKey);
  }
  // A finger, or the mouse on the scroll bar, which belongs to the list and not to a message in it.
  return event.type === 'touchmove' || event.target === event.currentTarget;
}

/**
 * Something else has moved the list up, such as Teams going to an older message. While the height
 * changes, the browser moves a list as well when it has become shorter, but not by a whole screen
 * more than that.
 */
function wasMovedUp({ list, changed, top, height }: Hold): boolean {
  if (hiddenBelow(list) < 2) return false;
  const moved = top - list.scrollTop;
  const shorter = height - list.scrollHeight;
  if (!changed && shorter === 0) return moved > 1;
  return moved - Math.max(shorter, 0) > list.clientHeight;
}

/**
 * Our views have another height than the text they replace. A list that shows its end has to go on
 * showing it, or the newest message slips out of sight. Call the returned function right before
 * each change of a view in the message `content`.
 */
export function createEndKeeper(): (content: Element) => void {
  let held: Hold | null = null;
  /** A list that is known not to be at its end, until the next frame. */
  let passedOver: Element | null = null;
  let leftAloneUntil = 0;
  const watched = new WeakSet<Element>();

  function watch(list: Element): void {
    if (watched.has(list)) return;
    watched.add(list);
    const onInput = (event: Event): void => {
      if (!goesUp(event)) return;
      leftAloneUntil = performance.now() + LEAVE_ALONE_MS;
      if (held?.list === list) held = null;
    };
    for (const type of ['wheel', 'keydown', 'touchmove', 'pointerdown']) {
      list.addEventListener(type, onInput, { passive: true, capture: true });
    }
  }

  function onFrame(hold: Hold): void {
    if (held !== hold) return;
    const { list } = hold;
    if (wasMovedUp(hold) || performance.now() >= hold.until) {
      held = null;
      return;
    }
    if (hiddenBelow(list) >= 2) list.scrollTop = list.scrollHeight;
    hold.changed = false;
    hold.top = list.scrollTop;
    hold.height = list.scrollHeight;
    requestAnimationFrame(() => onFrame(hold));
  }

  function passOver(list: Element): void {
    held = null;
    passedOver = list;
    requestAnimationFrame(() => (passedOver = null));
  }

  // Measuring makes the browser lay out the page, so it is done for the first change of a frame only.
  return (content) => {
    const list = content.closest(SEL.messageList);
    if (!list || list === passedOver) return;
    watch(list);
    const now = performance.now();
    if (now < leftAloneUntil) return;
    if (held?.list === list) {
      if (!held.changed && wasMovedUp(held)) return passOver(list);
      held.changed = true;
      held.until = now + SETTLE_MS;
      return;
    }
    const height = list.scrollHeight;
    const top = list.scrollTop;
    if (height - top - list.clientHeight >= AT_END_PX) return passOver(list);
    const hold: Hold = { list, changed: true, until: now + SETTLE_MS, top, height };
    held = hold;
    requestAnimationFrame(() => onFrame(hold));
  };
}
