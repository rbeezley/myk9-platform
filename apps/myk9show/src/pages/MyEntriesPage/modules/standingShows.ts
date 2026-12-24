/**
 * Wait-list places and draw entries sorted into their shows for My Shows (MYK9-3433 step 5). Each
 * joins the row of the show it is for; a show where the exhibitor only waits or is in a draw (no
 * entry row, MYK9-417) gets a row of its own, dated from its trial days.
 *
 * @module MyEntriesPage/modules/standingShows
 */

import { SHOW_NOT_PUBLISHED_LABEL } from '@/lib/showNotPublished';
import type { WaitListEntry } from '@/types/waitlist-types';
import type { DrawRequestLine } from './drawRequestsRead';
import { getOfferDisplayState } from './waitlistOfferState';

export interface StandingShow {
  /** The show id, or the show's name when its show could not be read. */
  key: string;
  showId: string | null;
  showName: string;
  /** The first and last trial day of its places and draw entries, at local midnight, when known. */
  showDate: Date | undefined;
  showEndDate: Date | undefined;
  places: WaitListEntry[];
  drawLines: DrawRequestLine[];
}

function localDay(isoDay: string | null | undefined): Date | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDay ?? '');
  if (!match) return undefined;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

/** Every show that holds a place or a draw entry, in the order it was first met. */
export function groupStandingsByShow(
  places: readonly WaitListEntry[],
  drawLines: readonly DrawRequestLine[] = []
): Map<string, StandingShow> {
  const shows = new Map<string, StandingShow>();
  const showFor = (showId: string | null | undefined, name: string, trialDate?: string | null) => {
    const showName = name || SHOW_NOT_PUBLISHED_LABEL;
    const key = showId ?? `show-name:${showName}`;
    const show = shows.get(key) ?? {
      key,
      showId: showId ?? null,
      showName,
      showDate: undefined,
      showEndDate: undefined,
      places: [],
      drawLines: [],
    };
    const day = localDay(trialDate);
    if (day) {
      if (!show.showDate || day < show.showDate) show.showDate = day;
      if (!show.showEndDate || day > show.showEndDate) show.showEndDate = day;
    }
    shows.set(key, show);
    return show;
  };
  for (const place of places) {
    showFor(place.showId, place.showName, place.trialDate).places.push(place);
  }
  for (const line of drawLines) {
    showFor(line.showId, line.showName, line.trialDate).drawLines.push(line);
  }
  return shows;
}

const startOf = (show: StandingShow) => show.showDate?.getTime() ?? Number.MAX_SAFE_INTEGER;

/**
 * The shows no entry group holds, soonest first, an undated show last; split into those still to
 * come and those whose last known day has passed (`todayStart` is local midnight today).
 */
export function standingOnlyShows(
  shows: ReadonlyMap<string, StandingShow>,
  groupShowIds: ReadonlySet<string>,
  todayStart: number
): { upcoming: StandingShow[]; past: StandingShow[] } {
  const only = [...shows.values()]
    .filter(show => !show.showId || !groupShowIds.has(show.showId))
    .sort((a, b) => startOf(a) - startOf(b));
  const isPast = (show: StandingShow) =>
    show.showEndDate !== undefined && show.showEndDate.getTime() < todayStart;
  return { upcoming: only.filter(show => !isPast(show)), past: only.filter(isPast) };
}

/** The show key holding the place a `?waitlistOffer=` link names, so its row can open. */
export function showKeyOfPlace(
  shows: ReadonlyMap<string, StandingShow>,
  placeId: string | null
): string | null {
  if (!placeId) return null;
  for (const show of shows.values()) {
    if (show.places.some(place => place.id === placeId)) return show.key;
  }
  return null;
}

/**
 * The facts a row adds for what it holds besides entries. "On a waitlist" only while a place is
 * still in line or offered: a place a link pulled in only to explain a closed offer (expired,
 * declined, withdrawn, paid) says nothing here, so the row never contradicts the explanation.
 */
export function standingNotes(show: StandingShow | undefined, now: Date): string[] {
  if (!show) return [];
  const activePlace = show.places.some(place => {
    const state = getOfferDisplayState(place, now);
    return state === 'waiting' || state === 'offered' || state === 'checking';
  });
  return [
    ...(activePlace ? ['On a waitlist'] : []),
    // Only a request still waiting for its draw; a finished draw says its outcome inside the row.
    ...(show.drawLines.some(line => line.status === 'requested' && !line.unsuccessful)
      ? ['In a random draw']
      : []),
  ];
}
