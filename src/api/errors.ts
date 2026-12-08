// What the page does with an error from the timeline API. One rule for an ended session, one place errors are shown.

import { ApiError } from "./client";

export const SIGNED_OUT_MESSAGE = "You're signed out (the session expired). Sign in again; your unsaved changes are kept in this browser.";

export const isSignedOut = (e: unknown): boolean => e instanceof ApiError && e.status === 401;

export interface ApiErrorSinks {
  /** The session ended: forget it and say so (once). */
  signedOut(): void;
  /** Where this caller shows an error (a banner, the dialog's error line). */
  show(message: string): void;
}

/**
 * 401 means signed out, the same everywhere. Anything else is shown with `describe` (default: the error's own words).
 * Callers handle their own special cases (403 not listed, 409 conflict) before calling this.
 */
export function handleApiError(e: unknown, sinks: ApiErrorSinks, describe: (e: unknown) => string = errorText): void {
  if (isSignedOut(e)) sinks.signedOut();
  else sinks.show(describe(e));
}

export const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));
