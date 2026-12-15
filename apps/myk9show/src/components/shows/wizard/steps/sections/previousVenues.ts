import type { Show } from '@/types/show-types';

export interface PreviousVenue {
  location: string;
  latitude: number | null;
  longitude: number | null;
}

const MAX_VENUES = 8;

const normalize = (value: string) => value.trim().replace(/\s+/g, ' ').toLowerCase();

const hasPin = (show: Show) =>
  typeof show.latitude === 'number' &&
  Number.isFinite(show.latitude) &&
  typeof show.longitude === 'number' &&
  Number.isFinite(show.longitude);

/**
 * MYK9-3066: venues a club has already used, read from its earlier shows so a
 * venue is typed and pinned once. Nothing is stored separately, so each past
 * show keeps its own address. Newest show first; a venue's pin comes from its
 * most recent show that has one.
 */
export function getPreviousVenues(
  shows: readonly Show[],
  clubId: string | undefined,
  excludeShowId?: string
): PreviousVenue[] {
  if (!clubId) return [];
  const byVenue = new Map<string, PreviousVenue>();
  const newestFirst = shows
    .filter(show => show.clubId === clubId && show.id !== excludeShowId)
    .sort((a, b) => (b.startDate || '').localeCompare(a.startDate || ''));
  for (const show of newestFirst) {
    const location = (show.location || '').trim();
    if (!location) continue;
    const key = normalize(location);
    const existing = byVenue.get(key);
    if (!existing) {
      byVenue.set(key, {
        location,
        latitude: hasPin(show) ? (show.latitude as number) : null,
        longitude: hasPin(show) ? (show.longitude as number) : null,
      });
    } else if (existing.latitude === null && hasPin(show)) {
      existing.latitude = show.latitude as number;
      existing.longitude = show.longitude as number;
    }
  }
  return [...byVenue.values()].slice(0, MAX_VENUES);
}

/** First line is the venue name; the rest is the address. */
export function venueLabel(location: string): string {
  const [first = '', ...rest] = location.split('\n');
  const tail = rest.join(', ').trim();
  return tail ? `${first.trim()} (${tail})` : first.trim();
}
