/**
 * Protocol between the content script (isolated world) and bridge.js (the page's own world).
 *
 * Teams' box is a CKEditor 5 editor that undoes direct DOM edits, and its API object is only
 * reachable from the page's world. Both sides use synchronous DOM events with JSON text, so a
 * request is answered before dispatchEvent returns.
 *
 * The page can see and forge these events. Nothing secret may travel here: only the encrypted
 * message or a public key goes in, and the content script checks the result in the DOM itself.
 */
export const BRIDGE_REQUEST = 'tce-bridge-request';
export const BRIDGE_RESPONSE = 'tce-bridge-response';

/** Set for the length of one request on the editor element the request is about. */
export const BRIDGE_TARGET_ATTR = 'data-tce-target';

export type BridgeOp =
  /** Is there an editor API on the target? */
  | 'probe'
  /** Empty the editor and keep what was there for "restore". */
  | 'stash'
  /** Replace the whole content with `text`, one plain paragraph per line. */
  | 'write'
  /** Empty the editor. */
  | 'clear'
  /** Put back what the last "stash" on this editor removed. */
  | 'restore';

export interface BridgeRequest {
  id: string;
  op: BridgeOp;
  /** Value of BRIDGE_TARGET_ATTR on the editor element. */
  target: string;
  text?: string;
}

export interface BridgeResponse {
  id: string;
  ok: boolean;
  /** Short machine-readable reason, for diagnostics only. */
  reason?: string;
}
