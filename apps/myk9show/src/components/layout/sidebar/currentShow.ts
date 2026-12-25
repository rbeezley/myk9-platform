/**
 * The show shortcuts under Home: what a secretary or club admin is working on, one tap from
 * anywhere (MYK9-1269). Automatic by default, with up to two shows pinned from the Home cards
 * (MYK9-1490, MYK9-3561). Owner rules, 2026-12-24:
 *
 * - At most two shows are listed. A show happening today comes first and is never listed twice.
 * - Pinned shows follow, soonest first. Pins are kept while today's show takes a slot, and a pin
 *   is never replaced for the viewer.
 * - A finished show waiting to be closed takes a free slot; closing or cancelling removes it.
 * - With none of those: the next upcoming show, or nothing.
 */

import type { Show } from '@/types/show-types';
import { showsPaneGroupFor } from '@/components/shows/browse/showsPaneGroups';

/** Kept from the single pin it grew out of, so a show pinned before stays pinned. */
export const PINNED_SHOWS_KEY = 'myk9:current-show-choice';

export const MAX_PINNED_SHOWS = 2;
/** The sidebar never lists more shows than this; a second pin waits while today's show is on. */
export const MAX_RAIL_SHOWS = 2;

/** Longest label the 6rem (96px) rail holds on two short lines before it is shortened. */
const RAIL_LABEL_MAX = 18;

export type RailShowReason = 'today' | 'pinned' | 'next' | 'finished';

export interface RailShow<T extends Show = Show> {
  show: T;
  reason: RailShowReason;
}

/** Not yet closed or cancelled: the shows that can appear in the sidebar or be pinned. */
export function isOpenShow(show: Show): boolean {
  return show.status !== 'completed' && show.status !== 'cancelled';
}

const byStartDate = (a: Show, b: Show) =>
  (a.startDate ?? '').localeCompare(b.startDate ?? '') || a.name.localeCompare(b.name);

/** The shortcuts to draw, in order. `openShows` are the viewer's managed shows that pass `isOpenShow`. */
export function pickRailShows<T extends Show>(
  openShows: readonly T[],
  pinnedIds: readonly string[],
  now: Date
): RailShow<T>[] {
  const sorted = [...openShows].sort(byStartDate);
  // A draft is not on show yet, so it never takes Today from a live one.
  const today = sorted.find(
    show => show.status !== 'draft' && showsPaneGroupFor(show, now) === 'today'
  );
  const picks: RailShow<T>[] = [
    ...(today ? [{ show: today, reason: 'today' as const }] : []),
    ...sorted
      .filter(show => pinnedIds.includes(show.id) && show.id !== today?.id)
      .map(show => ({ show, reason: 'pinned' as const })),
  ].slice(0, MAX_RAIL_SHOWS);

  // A finished show waiting to be closed takes a free slot. A draft whose dates passed never
  // ran, so it has nothing left to wrap up.
  const finished = sorted
    .filter(
      show =>
        show.status !== 'draft' &&
        showsPaneGroupFor(show, now) === 'past' &&
        !picks.some(pick => pick.show.id === show.id)
    )
    .at(-1);
  if (finished && picks.length < MAX_RAIL_SHOWS) {
    picks.push({ show: finished, reason: 'finished' });
  }
  if (picks.length > 0) return picks;

  const next = sorted.find(show => ['today', 'upcoming'].includes(showsPaneGroupFor(show, now)));
  return next ? [{ show: next, reason: 'next' }] : [];
}

/**
 * The rail label for a show name: whole words up to about 18 characters, then an ellipsis. A single
 * word wider than that is cut. The full name stays in the tooltip and the accessible name.
 */
export function truncateRailTitle(name: string, max: number = RAIL_LABEL_MAX): string {
  const trimmed = name.trim();
  if (trimmed.length <= max) return trimmed;
  const head = trimmed.slice(0, max);
  const lastSpace = head.lastIndexOf(' ');
  const wholeWords = trimmed[max] === ' ' || lastSpace <= 0 ? head : head.slice(0, lastSpace);
  return `${wholeWords.trimEnd()}…`;
}

/** Per-device memory. Storage can throw (private window, blocked site data): the answer is "none". */
export function readPinnedShowIds(): string[] {
  try {
    const stored = window.localStorage.getItem(PINNED_SHOWS_KEY);
    return stored ? stored.split(',').filter(Boolean) : [];
  } catch {
    return [];
  }
}

export function writePinnedShowIds(ids: readonly string[]): void {
  try {
    if (ids.length === 0) window.localStorage.removeItem(PINNED_SHOWS_KEY);
    else window.localStorage.setItem(PINNED_SHOWS_KEY, ids.join(','));
  } catch {
    // A lost memory only means the rail falls back to the automatic pick.
  }
}
