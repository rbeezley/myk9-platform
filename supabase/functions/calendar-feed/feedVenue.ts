import { showPublicFacts, type ShowPublicVenueFields } from '../_shared/showPublicFacts.ts';

/**
 * The event location: the venue by the same rule as the public page, the premium and the emails
 * (MYK9-2490, MYK9-2635), on one line because a calendar LOCATION is one line. "Venue to be
 * announced" when the show has none.
 */
export function feedVenue(show: ShowPublicVenueFields | null | undefined): string {
  return showPublicFacts(show, null).venueOneLine;
}
