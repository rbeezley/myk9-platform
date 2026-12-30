/**
 * How many of a show's live class entries the club has accepted, and how many still wait for the
 * secretary's review (MYK9-3294, show card status line).
 *
 * "Paid" and "accepted" are different facts: a paid entry can still be pending review, so the
 * card says "Paid · 2 accepted · 1 pending review" rather than letting "Paid" stand for both.
 * Only expected rows count: a withdrawn, pulled (day-of too), moved, declined or deleted row is not
 * an entry the club is still deciding on, and a waitlist place is neither accepted nor under review.
 *
 * @module MyEntriesPage/modules/showReviewCounts
 */

import { EntryStatus } from '@/types/show-registration-types';
import type { EntryClass, MyEntry } from './my-entries-types';
import { isExpectedClass } from './myShowLifecycle';
import { isAwaitingSecretaryDecision } from './paidStripSeen';
import type { EntryStatusKind } from '@/services/entryDisplay/entryDisplaySelectors';

export interface ShowReviewCounts {
  accepted: number;
  /** Live classes the secretary has not decided on yet (the class row's "Pending review"). */
  pendingReview: number;
}

export function isWaitlistPlace(cls: EntryClass): boolean {
  return (
    cls.entryStatus === EntryStatus.WAITLIST ||
    cls.entryStatusKind === 'waitlist' ||
    Boolean(cls.isOpenWaitlistOffer)
  );
}

/**
 * Kinds the secretary has accepted, including day-of progress: a class stays accepted once its dog
 * is in the ring or scored, so the count never falls as a multi-day show runs (Codex, PR 5560).
 */
const ACCEPTED_KINDS: ReadonlySet<EntryStatusKind> = new Set<EntryStatusKind>([
  'accepted',
  'in_ring',
  'completed',
]);

/** An expected class the secretary has accepted, so its dog had a place to run. */
export function isAcceptedExpectedClass(cls: MyEntry['classes'][number]): boolean {
  return (
    isExpectedClass(cls) &&
    !isWaitlistPlace(cls) &&
    !isAwaitingSecretaryDecision(cls.entryStatus, cls.entryStatusKind) &&
    ACCEPTED_KINDS.has(cls.entryStatusKind)
  );
}

/** A live class the secretary has not decided on yet. */
export function isAwaitingReviewClass(cls: MyEntry['classes'][number]): boolean {
  // Expected = live by lifecycle, not deleted, and not pulled day-of (the dog card says Pulled).
  // Read the decision the way the paid strip does: a raw `paid` row is kind `accepted` but
  // still PENDING (payment is not acceptance), and move-up-requested rows still wait on
  // the secretary. An expired offer is not expected (MYK9-3801).
  return (
    isExpectedClass(cls) &&
    !isWaitlistPlace(cls) &&
    isAwaitingSecretaryDecision(cls.entryStatus, cls.entryStatusKind)
  );
}

export function countShowReview(orders: readonly MyEntry[]): ShowReviewCounts {
  let accepted = 0;
  let pendingReview = 0;
  for (const order of orders) {
    for (const cls of order.classes) {
      if (isAwaitingReviewClass(cls)) pendingReview += 1;
      else if (isAcceptedExpectedClass(cls)) accepted += 1;
    }
  }
  return { accepted, pendingReview };
}
