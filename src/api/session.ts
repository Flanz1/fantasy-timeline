// Signing in with GitHub, the way editor.garmeley.com does it. The page sends the person to the timeline API, which
// sends them to GitHub and back here with `#session=…`: a token the API signed. Without "Keep me signed in" it lives
// in sessionStorage (this tab only, 12 hours); with it, in localStorage for 30 days, renewed while the page is used.
// The token is never logged and never sent anywhere but the API.

const SESSION_KEY = "fantasy-timeline:session";
const NONCE_KEY = "fantasy-timeline:signin-nonce";

function tryStorage<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch {
    return fallback;
  }
}

export const sessionStore = {
  get: (): string | null => tryStorage(() => localStorage.getItem(SESSION_KEY), null) ?? tryStorage(() => sessionStorage.getItem(SESSION_KEY), null),
  /** Saves the session where it belongs: for 30 days when it was asked to be remembered, else for this tab. */
  set(token: string): void {
    const remember = sessionRemembers(token);
    tryStorage(() => (remember ? localStorage : sessionStorage).setItem(SESSION_KEY, token), undefined);
    tryStorage(() => (remember ? sessionStorage : localStorage).removeItem(SESSION_KEY), undefined);
  },
  clear(): void {
    tryStorage(() => sessionStorage.removeItem(SESSION_KEY), undefined);
    tryStorage(() => localStorage.removeItem(SESSION_KEY), undefined);
  },
};

/**
 * What the page may read from its own token ("<base64url json>.<mac>"). It can't check the signature (the API does,
 * on every request); it only reads the expiry and the "Keep me signed in" mark, to decide where to store the token and
 * when to renew it.
 */
export function tokenInfo(token: string): { exp: number; remember: boolean } | null {
  try {
    const body = token.split(".")[0].replace(/-/g, "+").replace(/_/g, "/");
    const p = JSON.parse(atob(body + "===".slice((body.length + 3) % 4))) as { exp?: unknown; m?: unknown };
    return typeof p.exp === "number" ? { exp: p.exp, remember: p.m === 1 } : null;
  } catch {
    return null;
  }
}

export const sessionRemembers = (token: string): boolean => tokenInfo(token)?.remember ?? false;

/** A remembered session is renewed when it has less than this left (29 of its 30 days: about once a day). */
export const RENEW_BELOW_SECONDS = 29 * 86400;
/** A tab-only session (12 hours) is renewed when it has less than this left, so an open tab stays signed in. */
export const RENEW_TAB_BELOW_SECONDS = 6 * 3600;

/** Should the page ask the API for a fresh token? Only sessions that are still valid and have used up part of their time. */
export function needsRenewal(token: string, now = Date.now() / 1000): boolean {
  const i = tokenInfo(token);
  return !!i && i.exp > now && i.exp - now < (i.remember ? RENEW_BELOW_SECONDS : RENEW_TAB_BELOW_SECONDS);
}

/** How long to wait before looking again: a few hours for a 30-day session, an hour for a 12-hour tab session. */
export function renewCheckMs(token: string): number {
  return sessionRemembers(token) ? 6 * 3600_000 : 3600_000;
}

/** Leaves for GitHub. The API sends the person back to this page with `#session=…` (or `#signin-error=…`). */
export function startSignIn(api: string, remember: boolean): void {
  // A random value for this tab: the session is only accepted back with the same value, so a #session= link from
  // elsewhere signs nobody in.
  const nonce = Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, "0")).join("");
  // Without sessionStorage sign-in can't be bound to this tab; takeFragment then refuses it.
  tryStorage(() => sessionStorage.setItem(NONCE_KEY, nonce), undefined);
  const back = location.origin + location.pathname + location.search;
  location.href = `${api}/auth/login?return=${encodeURIComponent(back)}&nonce=${nonce}${remember ? "&remember=1" : ""}`;
}

/** What the sign-in left in the address: a session, or why it failed. The fragment is removed right away. */
export function takeFragment(): { session?: string; error?: string } {
  const m = /^#(session|signin-error)=([^&]*)(?:&nonce=([A-Za-z0-9_-]*))?$/.exec(location.hash);
  if (!m) return {};
  history.replaceState(null, "", location.pathname + location.search);
  const mine = tryStorage(() => sessionStorage.getItem(NONCE_KEY), null);
  tryStorage(() => sessionStorage.removeItem(NONCE_KEY), undefined);
  const ours = !!mine && m[3] === mine;
  if (m[1] === "signin-error") {
    // The API always sends the tab's value back with the error too. Without it the link came from elsewhere: ignore
    // it, so it can't put its own words on the page.
    if (!ours) return {};
    try {
      return { error: decodeURIComponent(m[2]) };
    } catch {
      return { error: "Sign-in didn't work. Try again." };
    }
  }
  if (!ours) return { error: "That sign-in didn't start on this page, so it was ignored. Sign in again." };
  return { session: m[2] };
}
