/**
 * Keep an exhibitor's entered shows on the device (MYK9-601).
 *
 * My Shows reads the authoritative view online, and offline falls back to the
 * replication snapshot. That snapshot only holds a show once something synced
 * it (the show-day screens, the offline-ready badge), so an exhibitor who only
 * ever opened My Shows had nothing to fall back to: a cold offline boot showed
 * "still confirming your account" with every entry hidden. After a CONFIRMED
 * read, this saves each show that still matters through the same at-show sync
 * the show-day screens use, so the offline read has rows to show.
 *
 * Best effort: a failed save changes nothing the page shows today.
 *
 * @module features/account-entry-read/saveEnteredShowsOffline
 */

import { syncAtShowData } from '@/features/at-show/atShowDataAdapter';
import { replicatedArmbandsTable } from '@/services/replication';
import { logger } from '@/services/LoggingService';
import { getSyncAccountId } from '@/services/replication/attendedShowsFilter';
import { takeArmbandCatchUp } from '@/services/database/entries/armbandCatchUp';

/** A cap, so an account with many shows cannot start an unbounded sync burst. */
export const MAX_SHOWS_SAVED_OFFLINE = 6;

/**
 * The shows worth saving: entered, and not over, nearest first so the cap drops
 * the farthest-off shows rather than the next event. A show with no end date is
 * kept and ranked as running now, because dropping it would hide entries.
 *
 * `cutoff` is a `YYYY-MM-DD` day: shows that ended before it are skipped. The
 * caller passes yesterday's UTC date so a show still running on its last local
 * day is kept in every US time zone (UTC midnight comes first); keeping one
 * ended show a day too long costs one sync.
 */
export function pickShowsToSaveOffline(
  rows: ReadonlyArray<Record<string, unknown>>,
  cutoff: string
): string[] {
  const endByShow = new Map<string, string>();
  for (const row of rows) {
    const showId = row.show_id;
    if (typeof showId !== 'string' || !showId) continue;
    const show = row.show as { end_date?: string | null } | null | undefined;
    const endDate = typeof show?.end_date === 'string' ? show.end_date : cutoff;
    if (endDate < cutoff) continue;
    endByShow.set(showId, endDate);
  }
  return [...endByShow.entries()]
    .sort(([, a], [, b]) => (a < b ? -1 : a > b ? 1 : 0))
    .slice(0, MAX_SHOWS_SAVED_OFFLINE)
    .map(([showId]) => showId);
}

/** Save the entered, not-yet-over shows for offline use. Never throws. */
export function saveEnteredShowsOffline(
  rows: ReadonlyArray<Record<string, unknown>>,
  now: Date = new Date()
): void {
  const cutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const showIds = pickShowsToSaveOffline(rows, cutoff);
  // MYK9-3216: a read that named new shows already started an armband sync; take it now, before the
  // shows save, so the batch reuses it instead of running a second refresh behind it. Taken even
  // when nothing qualifies, so an unused handle never lingers for a later save.
  const catchUp = takeArmbandCatchUp(getSyncAccountId(), showIds);
  if (showIds.length === 0) return;
  // One show at a time, and the account-wide armbands once for the whole batch (MYK9-3206): each
  // show's own sync leaves them out, so six shows cost one armband refresh, not six. Every show is
  // remembered as attended before it runs, so the one refresh covers all of them.
  void (async () => {
    for (const showId of showIds) {
      try {
        await syncAtShowData(showId, { skipArmbands: true });
      } catch (error) {
        logger.warn('Could not save an entered show for offline use', 'database', {
          showId,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
    try {
      // The catch-up read the attended set after every show was remembered, so a successful one
      // already covers this batch; a failed one is retried here.
      if (catchUp && (await catchUp)) return;
      await replicatedArmbandsTable.sync();
    } catch (error) {
      logger.warn('Could not save the armbands for offline use', 'database', {
        error: error instanceof Error ? error.message : String(error),
      });
    }
  })();
}
