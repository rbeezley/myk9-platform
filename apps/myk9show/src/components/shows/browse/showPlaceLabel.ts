import type { Show } from '@/types/show-types';

// "<street or venue>, <city>, <ST> [zip]" — the shape secretaries type into the one
// free-text location field. Anything that does not end that way is shown as typed.
const CITY_STATE_TAIL = /,\s*([^,\d][^,]*?),\s*([A-Za-z]{2})(?:\s+\d{5}(?:-\d{4})?)?\s*$/;

/**
 * MYK9-2986: the city and state are what tell similar shows apart on a phone, so they
 * lead when the stored location ends in "City, ST [zip]". The show wizard writes only
 * `location` (the separate city/state columns are never kept in step with it), so this
 * reads the location alone; a street-only or unrecognised value is shown unchanged and
 * the full address stays on the show page.
 */
export function getShowPlaceLabel(show: Pick<Show, 'location'>): string {
  const location = (show.location ?? '').replace(/\s*\r?\n\s*/g, ', ').trim();
  const match = CITY_STATE_TAIL.exec(location);
  if (!match?.[1] || !match[2]) return location;
  return `${match[1].trim()}, ${match[2].toUpperCase()}`;
}
