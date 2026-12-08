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
import { logger } from '@/services/LoggingService';

/** A cap, so an account with many shows cannot start an unbounded sync burst. */
export const MAX_SHOWS_SAVED_OFFLINE = 6;

/**
 * The shows worth saving: entered, and not over. A show with no end date is
 * kept, because dropping it would hide entries rather than save work.
 */
export function pickShowsToSaveOffline(
  rows: ReadonlyArray<Record<string, unknown>>,
  today: string
): string[] {
  const showIds = new Set<string>();
  for (const row of rows) {
    const showId = row.show_id;
    if (typeof showId !== 'string' || !showId) continue;
    const show = row.show as { end_date?: string | null } | null | undefined;
    const endDate = show?.end_date;
    if (typeof endDate === 'string' && endDate < today) continue;
    showIds.add(showId);
    if (showIds.size >= MAX_SHOWS_SAVED_OFFLINE) break;
  }
  return [...showIds];
}

/** Save the entered, not-yet-over shows for offline use. Never throws. */
export function saveEnteredShowsOffline(
  rows: ReadonlyArray<Record<string, unknown>>,
  now: Date = new Date()
): void {
  const today = now.toISOString().slice(0, 10);
  for (const showId of pickShowsToSaveOffline(rows, today)) {
    void Promise.resolve()
      .then(() => syncAtShowData(showId))
      .catch(error => {
        logger.warn('Could not save an entered show for offline use', 'database', {
          showId,
          error: error instanceof Error ? error.message : String(error),
        });
      });
  }
}
