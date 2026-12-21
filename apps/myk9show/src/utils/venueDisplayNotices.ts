/**
 * The venue display's rule for system notifications already on screen
 * (MYK9-3306, MYK9-3313). Import-free on purpose: the service worker and the
 * board page both use it, and the page must not pull in the worker's route
 * matcher, which compiles its patterns when its module loads.
 */

/** Tag of the neutral notice. Clicking it only closes it: the board stays put. */
export const VENUE_DISPLAY_HELD_TAG = 'myk9-venue-display-held';

/** The parts of a shown `Notification` the clearing reads. */
export interface ShownNotification {
  readonly tag: string;
  close: () => void;
}

/**
 * Notices shown before the board went up can still sit on screen (macOS and
 * Windows keep them) and be read or clicked by anyone at the TV. The board
 * closes them when it opens or comes back into view
 * (`useClearNoticesOnVenueDisplay`, MYK9-3313), and the next push that arrives
 * while a board is visible clears them again. They are only popups:
 * the inbox still has what they were about. The neutral notice stays, since it
 * carries no private text.
 */
export async function closeNoticesExceptHeld(
  getNotifications: () => Promise<readonly ShownNotification[]>
): Promise<void> {
  try {
    for (const notice of await getNotifications()) {
      if (notice.tag !== VENUE_DISPLAY_HELD_TAG) notice.close();
    }
  } catch {
    /* clearing is best effort; nothing on the board depends on it */
  }
}
