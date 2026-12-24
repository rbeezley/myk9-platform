/**
 * Wait-list places sorted into their shows for My Shows (MYK9-3433 step 5). A place joins the row
 * of the show it is for; a show where the exhibitor only waits (no entry row, MYK9-417) gets a row
 * of its own, dated from its places' trial days.
 *
 * @module MyEntriesPage/modules/waitlistShowPlaces
 */

import type { WaitListEntry } from '@/types/waitlist-types';

export interface WaitlistShow {
  /** The show id, or the show's name when the place could not read its show. */
  key: string;
  showId: string | null;
  showName: string;
  /** The first and last trial day of its places, at local midnight, when known. */
  showDate: Date | undefined;
  showEndDate: Date | undefined;
  places: WaitListEntry[];
}

const keyOf = (place: WaitListEntry) => place.showId ?? `show-name:${place.showName}`;

function localDay(isoDay: string | null | undefined): Date | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDay ?? '');
  if (!match) return undefined;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

/** Every show that holds a place, in the order its first place arrived. */
export function groupWaitlistPlacesByShow(
  places: readonly WaitListEntry[]
): Map<string, WaitlistShow> {
  const shows = new Map<string, WaitlistShow>();
  for (const place of places) {
    const key = keyOf(place);
    const show = shows.get(key) ?? {
      key,
      showId: place.showId ?? null,
      showName: place.showName,
      showDate: undefined,
      showEndDate: undefined,
      places: [],
    };
    show.places.push(place);
    const day = localDay(place.trialDate);
    if (day) {
      if (!show.showDate || day < show.showDate) show.showDate = day;
      if (!show.showEndDate || day > show.showEndDate) show.showEndDate = day;
    }
    shows.set(key, show);
  }
  return shows;
}

/** The shows no entry group holds, soonest first; a show with no known day goes last. */
export function waitlistOnlyShows(
  shows: ReadonlyMap<string, WaitlistShow>,
  groupShowIds: ReadonlySet<string>
): WaitlistShow[] {
  return [...shows.values()]
    .filter(show => !show.showId || !groupShowIds.has(show.showId))
    .sort(
      (a, b) =>
        (a.showDate?.getTime() ?? Number.MAX_SAFE_INTEGER) -
        (b.showDate?.getTime() ?? Number.MAX_SAFE_INTEGER)
    );
}

/** The show key holding the place a `?waitlistOffer=` link names, so its row can open. */
export function showKeyOfPlace(
  shows: ReadonlyMap<string, WaitlistShow>,
  placeId: string | null
): string | null {
  if (!placeId) return null;
  for (const show of shows.values()) {
    if (show.places.some(place => place.id === placeId)) return show.key;
  }
  return null;
}
