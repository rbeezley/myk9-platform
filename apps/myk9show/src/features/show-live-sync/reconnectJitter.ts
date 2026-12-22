/**
 * Per-device spread for the reads a reconnect owes (MYK9-3340). When a venue's Wi-Fi comes back
 * every device hears `online` at the same instant, so without this they all read at once. Writes
 * (the queued-score upload) are never delayed.
 */

/** Background full sync passes: nobody is watching for them. */
export const RECONNECT_SYNC_JITTER_MS = 10_000;
/** Channel re-joins and the catch-up reads they owe: something on screen is waiting. */
export const RECONNECT_REJOIN_JITTER_MS = 5_000;

export function reconnectJitterMs(maxMs: number): number {
  return Math.floor(Math.random() * maxMs);
}
