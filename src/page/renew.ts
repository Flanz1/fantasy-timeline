// Keeps the signed-in session fresh: asks the API for a new token when the current one has used up part of its time.

import type { Api } from "../api/client";
import { needsRenewal, renewCheckMs } from "../api/session";
import type { Session } from "./session";

/**
 * Renews when the page opens and then on a timer while it stays open. The new token goes to `store`, which keeps it where
 * its own "Keep me signed in" mark says (a tab-only token stays in sessionStorage). An API that answers with the same
 * token changes nothing.
 */
export function keepFresh(session: Session, client: Pick<Api, "refresh">, token: string, store: { set(token: string): void }): void {
  session.cancelRenew();
  const generation = session.renewGeneration;
  let current = token;
  const renew = async () => {
    if (needsRenewal(current)) {
      let fresh: string | null = null;
      try {
        fresh = await client.refresh();
      } catch {
        // Offline or the API is down: try again later; the old token still works until it expires.
      }
      // Signed out, or a newer keepFresh took over, while the API was answering: drop the result.
      if (session.renewGeneration !== generation) return;
      if (fresh) {
        current = fresh;
        store.set(current);
      }
    }
    session.scheduleRenew(renew, renewCheckMs(current));
  };
  void renew();
}
