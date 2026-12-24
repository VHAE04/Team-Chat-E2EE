import { errorCodeOf, type ErrorCode } from '../../shared/errors';

export type Result<T> = { ok: true; value: T } | { ok: false; code: ErrorCode };

export interface ResultCache<T> {
  /** The answer, if there is one already. */
  peek(wire: string): Result<T> | null;
  /** Never rejects. Callers that ask for the same wire at the same time share one request. */
  load(wire: string): Promise<Result<T>>;
  /** Makes the next load ask again for everything that failed, including what is failing right now. */
  forgetFailures(): void;
  clear(): void;
}

/** Says nothing about the message itself, so the next time the message appears it is worth asking again. */
const PASSING: ReadonlySet<ErrorCode> = new Set<ErrorCode>(['INTERNAL', 'EXTENSION_RELOADED']);

export function createResultCache<T>(ask: (wire: string) => Promise<T>, limit = 500): ResultCache<T> {
  /** Oldest first: a Map keeps the order of insertion. */
  const settled = new Map<string, Result<T>>();
  const running = new Map<string, Promise<Result<T>>>();
  let epoch = 0;

  function remember(wire: string, result: Result<T>): void {
    settled.delete(wire);
    settled.set(wire, result);
    for (const oldest of settled.keys()) {
      if (settled.size <= limit) break;
      settled.delete(oldest);
    }
  }

  async function askOnce(wire: string): Promise<Result<T>> {
    try {
      return { ok: true, value: await ask(wire) };
    } catch (error) {
      return { ok: false, code: errorCodeOf(error) };
    }
  }

  async function run(wire: string): Promise<Result<T>> {
    for (;;) {
      const started = epoch;
      const result = await askOnce(wire);
      // Failed with the keys from before forgetFailures(): that answer is out of date.
      if (!result.ok && started !== epoch) continue;
      running.delete(wire);
      if (result.ok || !PASSING.has(result.code)) remember(wire, result);
      return result;
    }
  }

  function peek(wire: string): Result<T> | null {
    const result = settled.get(wire);
    if (!result) return null;
    remember(wire, result);
    return result;
  }

  return {
    peek,
    load(wire) {
      const known = peek(wire);
      if (known) return Promise.resolve(known);
      let promise = running.get(wire);
      if (!promise) {
        promise = run(wire);
        running.set(wire, promise);
      }
      return promise;
    },
    forgetFailures() {
      epoch++;
      for (const [wire, result] of settled) if (!result.ok) settled.delete(wire);
    },
    clear: () => settled.clear(),
  };
}
