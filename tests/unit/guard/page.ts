/** Listeners like the page's own, registered after ours, and a record of which of them ran. */
export function listenLikeThePage(types: readonly string[], element: Element): { seen: string[]; stop(): void } {
  const seen: string[] = [];
  const controller = new AbortController();
  const targets = { window, document, element };
  for (const [name, target] of Object.entries(targets)) {
    for (const type of types) {
      for (const capture of [true, false]) {
        target.addEventListener(type, () => seen.push(name), { capture, signal: controller.signal });
      }
    }
  }
  return { seen, stop: () => controller.abort() };
}

/** What `seen` holds after an event that nothing stopped. */
export const ALL_RAN = ['window', 'document', 'element', 'element', 'document', 'window'];
