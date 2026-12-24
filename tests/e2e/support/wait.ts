const INTERVAL_MS = 40;

/**
 * Repeats `probe` until it returns something truthy, and returns that. An exception counts as "not
 * yet": the page may be in the middle of a change. The last one is shown when time runs out.
 */
export async function until<T>(
  what: string,
  probe: () => T | Promise<T>,
  { timeout = 8_000, details }: { timeout?: number; details?: () => Promise<string> } = {},
): Promise<NonNullable<T>> {
  const end = Date.now() + timeout;
  let failure: unknown;
  for (;;) {
    try {
      failure = undefined;
      const value = await probe();
      if (value) return value;
    } catch (error) {
      failure = error;
    }
    if (Date.now() > end) break;
    await new Promise((resolve) => setTimeout(resolve, INTERVAL_MS));
  }
  const reason = failure instanceof Error ? `\nLast error: ${failure.message}` : '';
  const more = details ? `\n${await details().catch(() => '')}` : '';
  throw new Error(`Timed out after ${timeout} ms waiting until ${what}${reason}${more}`);
}
