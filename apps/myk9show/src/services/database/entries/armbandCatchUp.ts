/**
 * The armband sync a My Entries read starts when it names shows the device never attended
 * (MYK9-3018), kept so the offline save that follows the same read can reuse it instead of running
 * a second armband refresh right behind it (MYK9-3216).
 *
 * @module services/database/entries/armbandCatchUp
 */

/** A handle older than this belongs to an earlier read, so the save runs its own refresh. */
const CATCH_UP_HANDLE_TTL_MS = 15_000;

let pending: {
  run: Promise<boolean>;
  startedAt: number;
  accountId: string | null;
  showIds: ReadonlySet<string>;
} | null = null;

/** Remember the catch-up's armband sync for the account and shows its read named. */
export function noteArmbandCatchUp(
  run: Promise<boolean>,
  accountId: string | null,
  showIds: Iterable<string>,
  now: number = Date.now()
): void {
  pending = { run, startedAt: now, accountId, showIds: new Set(showIds) };
}

/**
 * Take the catch-up for the read that just finished. One take per catch-up, and it is handed over
 * only when it is for the same account, still fresh, and covers EVERY show the save is about to
 * keep; otherwise the save runs its own armband refresh.
 */
export function takeArmbandCatchUp(
  accountId: string | null,
  showIds: Iterable<string>,
  now: number = Date.now()
): Promise<boolean> | null {
  const handle = pending;
  pending = null;
  if (!handle || now - handle.startedAt > CATCH_UP_HANDLE_TTL_MS) return null;
  if (handle.accountId !== accountId) return null;
  for (const showId of showIds) if (!handle.showIds.has(showId)) return null;
  return handle.run;
}
