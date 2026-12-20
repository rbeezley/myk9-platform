/**
 * The armband sync a My Entries read starts when it names shows the device never attended
 * (MYK9-3018), kept so the offline save that follows the same read can reuse it instead of running
 * a second armband refresh right behind it (MYK9-3216).
 *
 * @module services/database/entries/armbandCatchUp
 */

/** A handle older than this belongs to an earlier read, so the save runs its own refresh. */
const CATCH_UP_HANDLE_TTL_MS = 15_000;

let pending: { run: Promise<boolean>; startedAt: number } | null = null;

/** Remember the catch-up's armband sync; resolves true only when it succeeded. */
export function noteArmbandCatchUp(run: Promise<boolean>, now: number = Date.now()): void {
  pending = { run, startedAt: now };
}

/**
 * Take the catch-up started by the read that just finished, if any. One take per catch-up, so a
 * later save never reuses it.
 */
export function takeArmbandCatchUp(now: number = Date.now()): Promise<boolean> | null {
  const handle = pending;
  pending = null;
  if (!handle || now - handle.startedAt > CATCH_UP_HANDLE_TTL_MS) return null;
  return handle.run;
}
