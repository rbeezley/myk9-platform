/**
 * The My Shows entry-status axis as ONE predicate, so the filter strip's
 * counts (asked about orders in `useMyEntriesFilters`) and the dog cards the
 * list renders (asked about each dog's class rows in `MyShowsList`) can never
 * disagree about what "Pending" means.
 *
 * Why the list needs it a second time: filtering happens on ORDERS, by each
 * order's dominant status, but the page renders DOGS. An order holding a
 * pending dog and an accepted dog survives the Accepted filter whole, so
 * without a dog-level pass the pending dog would render under "Accepted" and
 * vanish under "Pending" (Codex review on PR #2198).
 *
 * @module MyEntriesPage/modules/statusFilterPredicate
 */

import { EntryStatus, PaymentStatus } from '@/types/show-registration-types';
import { isPendingEntry, isWaitlistEntry } from '@/utils/entryPredicates';
import type { EntryStatusFilter, MyEntry } from './my-entries-types';
import { dominantStatus, dominantStatusKind } from './groupEntriesByOrder';
import type { EntryStatusKind } from '@/services/entryDisplay/entryDisplaySelectors';
import type { MyShowGroup } from './groupEntriesByShow';

export interface StatusFilterRow {
  entryStatus: EntryStatus;
  paymentStatus: PaymentStatus;
  /**
   * An open wait-list offer's unpaid row (`pending-payment`). It is a wait-list thing, not an entry
   * awaiting review: it belongs under Waitlist only, so the Waitlist filter keeps the class row that
   * carries the offer's Decline (MYK9-3294), and it is never counted under Pending.
   */
  isOpenWaitlistOffer?: boolean | undefined;
}

/**
 * Exhibitor-facing "your dog is in" predicate: a confirmed entry, including one
 * that has since been scored (COMPLETED) or has a pending move-up request.
 * Kept local to My Entries on purpose — the shared `isAcceptedEntry` stays
 * strict (ACCEPTED only) so secretary Entry Management's Accepted/Pending
 * buckets are unchanged.
 */
export function isExhibitorInEntry(e: { entryStatus: EntryStatus }): boolean {
  return (
    e.entryStatus === EntryStatus.ACCEPTED ||
    e.entryStatus === EntryStatus.COMPLETED ||
    e.entryStatus === EntryStatus.MOVE_UP_REQUESTED
  );
}

/** Does one row (an order, or a single class row) belong under this filter? */
export function matchesEntryStatusFilter(row: StatusFilterRow, status: EntryStatusFilter): boolean {
  if (row.isOpenWaitlistOffer) return status === 'any' || status === 'waitlist';
  switch (status) {
    case 'pending':
      return isPendingEntry(row);
    case 'accepted':
      return isExhibitorInEntry(row);
    case 'waitlist':
      return isWaitlistEntry(row);
    default:
      return true;
  }
}

/** Does this dog belong under the filter? True when any of its class rows does. */
function dogMatchesStatusFilter(
  dog: {
    entryStatus: EntryStatus;
    classes: {
      entryStatus?: EntryStatus | undefined;
      paymentStatus?: PaymentStatus | undefined;
      isOpenWaitlistOffer?: boolean | undefined;
    }[];
  },
  orderPaymentStatus: PaymentStatus,
  selectedStatus: EntryStatusFilter
): boolean {
  return dog.classes.some(cls =>
    matchesEntryStatusFilter(
      {
        entryStatus: cls.entryStatus ?? dog.entryStatus,
        paymentStatus: cls.paymentStatus ?? orderPaymentStatus,
        isOpenWaitlistOffer: cls.isOpenWaitlistOffer,
      },
      selectedStatus
    )
  );
}

/**
 * Does an ORDER belong under the filter? True when ANY of its dogs does — not
 * only when its dominant status does. An order holding a pending dog and an
 * accepted dog must survive "Pending", or the pending dog can never render
 * there (Codex review on PR #2198). The list then narrows the surviving order
 * to the matching dogs with `narrowDogsToStatus`, and the strip's counts ask
 * the same class predicate, so each visible class entry counts once.
 */
export function orderMatchesStatusFilter(
  order: MyEntry,
  selectedStatus: EntryStatusFilter
): boolean {
  if (selectedStatus === 'any') return true;
  if (order.dogs.length === 0)
    return matchesEntryStatusFilter(
      { ...order, isOpenWaitlistOffer: order.classes.some(cls => cls.isOpenWaitlistOffer) },
      selectedStatus
    );
  return order.dogs.some(dog => dogMatchesStatusFilter(dog, order.paymentStatus, selectedStatus));
}

/**
 * After show grouping, retain matching class rows and their dog cards.
 * A show with no matching dog is not rendered.
 */
export function narrowDogsToStatus(
  groups: MyShowGroup[],
  selectedStatus: EntryStatusFilter
): MyShowGroup[] {
  if (selectedStatus === 'any') return groups;
  const narrowed: MyShowGroup[] = [];
  for (const group of groups) {
    const ordersById = new Map(group.orders.map(order => [order.id, order]));
    const dogs = group.dogs.flatMap(dog => {
      const classes = dog.classes.filter(cls =>
        matchesEntryStatusFilter(
          {
            entryStatus: cls.entryStatus ?? dog.entryStatus,
            paymentStatus:
              cls.paymentStatus ??
              ordersById.get(cls.orderId)?.paymentStatus ??
              PaymentStatus.PENDING,
            isOpenWaitlistOffer: cls.isOpenWaitlistOffer,
          },
          selectedStatus
        )
      );
      const [first, ...rest] = classes;
      if (!first) return [];
      let entryStatus = first.entryStatus ?? dog.entryStatus;
      let entryStatusKind: EntryStatusKind | undefined = first.entryStatusKind;
      for (const cls of rest) {
        const next = cls.entryStatus ?? dog.entryStatus;
        entryStatusKind = dominantStatusKind(
          entryStatus,
          entryStatusKind,
          next,
          cls.entryStatusKind
        );
        entryStatus = dominantStatus(entryStatus, next);
      }
      return [{ ...dog, classes, entryStatus, entryStatusKind }];
    });
    if (dogs.length > 0) narrowed.push({ ...group, dogs });
  }
  return narrowed;
}
