/**
 * The route patterns of venue display screens (the TV run-order board), kept in
 * a module with no imports so the service worker can read them without pulling
 * React Router, and with it React, into its bundle (MYK9-3306). The app matches
 * them with React Router in `venueDisplayRoutes.ts`; the worker matches them in
 * `swVenueDisplay.ts`, and a test holds the two to the same answers.
 */
export const VENUE_DISPLAY_ROUTE_PATHS = ['/tv/:showId'] as const;
