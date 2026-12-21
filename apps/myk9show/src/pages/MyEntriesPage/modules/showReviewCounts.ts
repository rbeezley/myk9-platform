/**
 * How many of a show's live class entries the club has accepted, and how many still wait for the
 * secretary's review (MYK9-3294, show card status line).
 *
 * "Paid" and "accepted" are different facts: a paid entry can still be pending review, so the
 * card says "Paid · 2 accepted · 1 pending review" rather than letting "Paid" stand for both.
 * Only live rows count: a withdrawn, pulled, moved, declined or deleted row is not an entry the
 * club is still deciding on, and a waitlist place is neither accepted nor under review.
 *
 * @module MyEntriesPage/modules/showReviewCounts
 */

import type { MyEntry } from './my-entries-types';
import { isLiveByLifecycle } from './myShowLifecycle';

export interface ShowReviewCounts {
  accepted: number;
  /** Live classes the secretary has not decided on yet (the class row's "Pending review"). */
  pendingReview: number;
}

export function countShowReview(orders: readonly MyEntry[]): ShowReviewCounts {
  let accepted = 0;
  let pendingReview = 0;
  for (const order of orders) {
    for (const cls of order.classes) {
      if (cls.deletedAt != null || !isLiveByLifecycle(cls) || cls.isOpenWaitlistOffer) continue;
      if (cls.entryStatusKind === 'accepted' || cls.entryStatusKind === 'in_ring') {
        accepted += 1;
      } else if (cls.entryStatusKind === 'pending') {
        pendingReview += 1;
      }
    }
  }
  return { accepted, pendingReview };
}
