import type { Show } from '@/types/show-types';

/**
 * MYK9-2986: the city and state are what tell similar shows apart on a phone,
 * so they lead when both are known; otherwise fall back to the stored location
 * (street-only venues keep their address).
 */
export function getShowPlaceLabel(show: Pick<Show, 'location' | 'city' | 'state'>): string {
  const city = show.city?.trim();
  const state = show.state?.trim();
  if (city && state) return `${city}, ${state}`;
  return show.location;
}
