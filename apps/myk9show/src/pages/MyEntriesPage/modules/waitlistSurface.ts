/**
 * Reconciles the TWO sources My Shows has for "am I on a wait list".
 *
 * The show list reads the `entries` table. The "My Wait List Positions"
 * section reads the `waitlist_entries` table, which
 * is a different thing entirely: `add_to_waitlist` queues a dog for a full
 * class and need not create an entry row at all, and when it does the entry
 * sits at its own status ('submitted' in the MYK9-417 reproduction) rather
 * than 'waitlisted'.
 *
 * Nothing reconciled them, so the page once showed an empty state reading
 * "Nothing to do here right now" directly above a live "#1 · Juni · Interior
 * Advanced" position (MYK9-417). The rule is stated once, here, and the empty
 * state and the section both read the same answer. My Shows has no filter strip
 * since MYK9-3433, so only a receipt scope narrows what the page shows.
 *
 * @module MyEntriesPage/modules/waitlistSurface
 */

export interface WaitlistSurfaceInput {
  /**
   * Rows the section would RENDER: the positions the exhibitor holds (`waiting`
   * or `offered`) plus any terminal offer a `?waitlistOffer=` deep link pulled in
   * to explain. A dead offer still deserves its explanation, so it keeps the
   * section and the empty-state suppression.
   */
  displayedPositionCount: number;
  /** The positions query has not settled yet, so the count proves nothing. */
  isLoadingPositions: boolean;
  /**
   * An inbound `?showId=/?entryIds=` scope from My Payments' Receipt link is
   * on. It names specific entry rows; a wait-list position is not one of them
   * and we cannot tell which show it belongs to from the row the page holds,
   * so positions stay out rather than widening a list the banner has just
   * promised is narrowed.
   */
  isScoped: boolean;
}

export interface WaitlistSurface {
  /** Whether "My Wait List Positions" renders. */
  showPositions: boolean;
  /**
   * The exhibitor has wait-list standing at all, even under a receipt scope, so
   * the page must not tell them they have never entered a show.
   */
  hasPositions: boolean;
  /**
   * Whether an empty list may show its empty state. False while positions are
   * on screen or still loading: the empty state is a claim about the whole page.
   */
  allowEmptyState: boolean;
}

export function resolveWaitlistSurface({
  displayedPositionCount,
  isLoadingPositions,
  isScoped,
}: WaitlistSurfaceInput): WaitlistSurface {
  const hasPositions = isLoadingPositions || displayedPositionCount > 0;
  const showPositions = !isScoped && hasPositions;
  return { showPositions, hasPositions, allowEmptyState: !showPositions };
}
