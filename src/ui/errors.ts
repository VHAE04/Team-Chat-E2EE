import { describeError, errorCodeOf } from '../shared/errors';

/** A failure that is described by its own text and not by an ErrorCode. The text is shown to the user. */
export class PageError extends Error {}

export function errorText(error: unknown): string {
  return error instanceof PageError ? error.message : describeError(errorCodeOf(error));
}
