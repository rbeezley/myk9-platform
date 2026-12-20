/**
 * Venue display routes: screens meant for spectators, such as the TV run-order
 * board at `/tv/:showId` on a wall monitor or projector.
 *
 * The device driving one is often signed in to someone's personal account.
 * Nothing personal may appear on these screens: no app header or account menu,
 * no notification center, toasts or banners, and no spoken, sounded or
 * vibrated notifications (MYK9-3303). Alerts still reach the owner's inbox
 * unread; they are only kept off the public screen.
 *
 * INTENT: a venue screen shows the show, never the person who opened it.
 */
// Case-insensitive, like React Router's own matching: `/TV/show-1` renders the
// same board, so it must get the same treatment.
const VENUE_DISPLAY_PATH_PATTERNS: readonly RegExp[] = [/^\/tv(\/|$)/i];

export function isVenueDisplayPath(pathname: string): boolean {
  return VENUE_DISPLAY_PATH_PATTERNS.some(pattern => pattern.test(pathname));
}

/** Reads the live location, for code that runs outside the router (delivery callbacks). */
export function isOnVenueDisplay(): boolean {
  return typeof window !== 'undefined' && isVenueDisplayPath(window.location.pathname);
}
