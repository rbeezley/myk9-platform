import { matchRoutes } from 'react-router-dom';
import { VENUE_DISPLAY_ROUTE_PATHS } from './venueDisplayRoutePaths';

export { VENUE_DISPLAY_ROUTE_PATHS };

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
 * Matched with React Router's own `matchRoutes` against the route's own
 * pattern, so every URL the router renders as the board (any letter case,
 * percent-encoded segments, a trailing slash) is a venue display here too. A
 * hand-written regex drifted from the router twice (MYK9-3303 review).
 *
 * INTENT: a venue screen shows the show, never the person who opened it.
 *
 * The service worker keeps push notifications off these screens too, with its
 * own React-free matcher (`swVenueDisplay.ts`, MYK9-3306).
 */
const VENUE_DISPLAY_ROUTES = VENUE_DISPLAY_ROUTE_PATHS.map(path => ({ path }));

export function isVenueDisplayPath(pathname: string): boolean {
  return matchRoutes(VENUE_DISPLAY_ROUTES, pathname) !== null;
}

/** Reads the live location, for code that runs outside the router (delivery callbacks). */
export function isOnVenueDisplay(): boolean {
  return typeof window !== 'undefined' && isVenueDisplayPath(window.location.pathname);
}
