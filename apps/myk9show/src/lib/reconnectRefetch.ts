/**
 * Which cached reads a reconnect must repeat (MYK9-3340). Re-reading everything made every device in
 * a venue hit the database at once, so only stale data is re-read, with one exception: an answer
 * that arrived around or during an outage may be a saved-copy fallback that looks like a fresh
 * success, so it is always read again.
 */

/** Reads can fail over to saved data before the browser reports the drop: the read deadline, twice. */
export const OUTAGE_LEAD_MS = 60_000;

/** When the latest outage began; a page that booted offline is already in one. */
let outageStartedAt =
  typeof navigator !== 'undefined' && !navigator.onLine ? Date.now() : Number.POSITIVE_INFINITY;

if (typeof window !== 'undefined') {
  window.addEventListener('offline', () => {
    outageStartedAt = Date.now();
  });
}

export function refetchOnReconnectPolicy(query: {
  state: { dataUpdatedAt: number };
}): true | 'always' {
  return query.state.dataUpdatedAt >= outageStartedAt - OUTAGE_LEAD_MS ? 'always' : true;
}
