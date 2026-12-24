import type { MockState } from './protocol';

let queue: Promise<unknown> = Promise.resolve();

/** Posts one after the other, so the server sees drafts and messages in the order they happened. */
export function post(path: string, body: object): Promise<void> {
  const next = queue.then(() => fetch(path, { method: 'POST', body: JSON.stringify(body) })).then(() => undefined);
  queue = next.catch(() => undefined);
  return next;
}

/** Null when nothing changed since `version`. */
export async function loadState(version: number): Promise<MockState | null> {
  const response = await fetch(`/api/state?v=${version}`);
  return response.status === 200 ? ((await response.json()) as MockState) : null;
}
