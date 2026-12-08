// Browser storage can be missing or refuse a call (a private window, blocked site data, a full disk). Every read and
// write of it goes through here, so the page works without it. This takes the call as a function and touches no
// browser object itself, so it sits in core, the one folder the API client may also import.

/** Runs a storage call; when it throws, gives `fallback` instead. */
export function tryStorage<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch {
    return fallback;
  }
}
