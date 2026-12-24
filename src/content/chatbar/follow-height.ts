import { SEL } from '../teams/selectors';

/** Less than a line of text, for what else on the page changes its height at the same time. */
const TOLERANCE_PX = 20;

/**
 * Our bar takes its room from the message list: for the key panel, or for a text of several lines.
 * A list that showed its end goes on showing it. Returns the function that stops this.
 */
export function followHeight(bar: Element, doc: Document): () => void {
  // jsdom, used by the unit tests, has no ResizeObserver.
  if (typeof ResizeObserver !== 'function') return () => undefined;
  let height = 0;
  const observer = new ResizeObserver(() => {
    const before = height;
    height = bar.getBoundingClientRect().height;
    const growth = height - before;
    if (growth <= 0) return;
    for (const list of doc.querySelectorAll(SEL.messageList)) {
      const hidden = list.scrollHeight - list.scrollTop - list.clientHeight;
      // No more is hidden than we have just taken, so the end was in sight before.
      if (hidden > 0 && hidden <= growth + TOLERANCE_PX) list.scrollTop = list.scrollHeight;
    }
  });
  observer.observe(bar);
  return () => observer.disconnect();
}
