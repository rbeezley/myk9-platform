/**
 * Groups flat per-class-per-dog entry rows into one card per online order.
 *
 * `getUserEntries` returns one row per class per dog. Grouping happens in two
 * layers:
 *  1. Order — rows sharing a `registrationId` belong to the same online order
 *     (one registration per handler per show, migration 054) and become one
 *     card. Rows with a null `registrationId` (secretary/mail-in entries)
 *     fall back to a show+dog key so nothing disappears and — per the
 *     existing behavior — each such dog still gets its own card.
 *  2. Dog — within an order, rows for the same dog merge into one
 *     `MyEntryDogGroup` (a dog entered in N classes produces N rows).
 *
 * @module MyEntriesPage/modules/groupEntriesByOrder
 */

import { EntryStatus } from '@/types/show-registration-types';
import type { EntryStatusKind } from '@/services/entryDisplay/entryDisplaySelectors';
import { buildOrderBalance } from './myEntryOrderBalance';
import { trialZonesOf } from './showPastInZones';
import type { EntryClass, MyEntry, MyEntryDogGroup } from './my-entries-types';

// Highest-priority status wins when merging class rows for the same dog, and
// again when merging dogs for the same order.
// COMPLETED tops the scale: a scored result is the strongest positive signal.
// ACCEPTED beats PENDING because the dog is in — the card should look "green".
// MOVE_UP_REQUESTED ties PENDING (both "awaiting"); a plain ACCEPTED sibling
// class still dominates. Terminal statuses (SCRATCHED, CANCELLED) lose to any
// active status.
const ENTRY_STATUS_PRIORITY: Record<EntryStatus, number> = {
  [EntryStatus.COMPLETED]: 7,
  [EntryStatus.ACCEPTED]: 6,
  [EntryStatus.PENDING]: 5,
  [EntryStatus.MOVE_UP_REQUESTED]: 5,
  [EntryStatus.WAITLIST]: 4,
  [EntryStatus.MISSING_INFO]: 3,
  [EntryStatus.MOVED]: 2,
  [EntryStatus.REJECTED]: 1,
  [EntryStatus.SCRATCHED]: 0,
  [EntryStatus.CANCELLED]: 0,
};

export function dominantStatus(a: EntryStatus, b: EntryStatus): EntryStatus {
  return (ENTRY_STATUS_PRIORITY[a] ?? 0) >= (ENTRY_STATUS_PRIORITY[b] ?? 0) ? a : b;
}

// When the legacy UI projection ties at PENDING, prefer the more informative
// canonical kind. Day-of states must win over a genuinely pending row so an
// order card never tells an exhibitor that a dog already in the ring awaits
// secretary approval.
const TIED_STATUS_KIND_PRIORITY: Record<EntryStatusKind, number> = {
  in_ring: 6,
  absent: 5,
  unknown: 4,
  pending: 3,
  move_up_requested: 2,
  accepted: 1,
  waitlist: 1,
  completed: 1,
  withdrawn: 1,
  not_accepted: 1,
  scratched: 1,
  moved: 1,
};

export function dominantStatusKind(
  aStatus: EntryStatus,
  aKind: EntryStatusKind | undefined,
  bStatus: EntryStatus,
  bKind: EntryStatusKind | undefined
): EntryStatusKind | undefined {
  const dominant = dominantStatus(aStatus, bStatus);
  if (dominant === aStatus && dominant !== bStatus) return aKind;
  if (dominant === bStatus && dominant !== aStatus) return bKind;

  const resolvedA = aKind ?? 'unknown';
  const resolvedB = bKind ?? 'unknown';
  return (TIED_STATUS_KIND_PRIORITY[resolvedA] ?? 0) >= (TIED_STATUS_KIND_PRIORITY[resolvedB] ?? 0)
    ? aKind
    : bKind;
}

interface OrderAccum {
  registrationId: string | null;
  showId: string;
  showName: string;
  isShowCancelled: boolean;
  /** MYK9-778: any row of the order saw the show closed out. */
  isShowClosedOut: boolean;
  isShowUnreadable: boolean;
  isShowHidden: boolean;
  showDate?: Date | undefined;
  showEndDate?: Date | undefined;
  location: MyEntry['location'];
  confirmationNumber?: string | undefined;
  paymentStatus: MyEntry['paymentStatus'];
  paymentMethod: string | null;
  entryCloseDate?: Date | undefined;
  /** shows.entry_close_time (HH:MM); absent reads as the 23:59 whole-day default. */
  entryCloseTime?: string | undefined;
  /** The show's entry-window zone (its first trial's), not the zone of the order's own trials. */
  entryWindowTimezone?: string | undefined;
  allowClassChangesAfterClose?: boolean | undefined;
  allowSameDayMoveUps?: boolean | undefined;
  submittedAt: Date;
  lastUpdated: Date;
  /** Sum of the rows' refunds, or null while no row carries one. */
  refundAmount: number | null;
  /** Latest refund date across the rows. */
  refundedAt?: Date | undefined;
  dogsByDogId: Map<string, MyEntryDogGroup>;
  dogOrder: string[];
}

/**
 * Fold one row's refund facts into the order.
 *
 * Refunds arrive on the RAW per-class rows, so an order's refund is the SUM of
 * its rows' amounts (a null amount is not a refund of zero — it is no refund at
 * all, and an order with no refunded row must report null, not 0, or every card
 * would claim a $0 refund was issued). The date is the LATEST across the rows,
 * which is the day the exhibitor last saw money come back.
 */
/** Same fold, per DOG: the refund note belongs to the dog whose row it was. */
function mergeDogRefund(dog: MyEntryDogGroup, row: MyEntry): void {
  // MYK9-2674: a one-class row's refund is stamped on that class (`withRowRefund`),
  // and the notes place it from the class's CURRENT state at render. Only a refund
  // no single class carries is folded into the dog here.
  if (row.classes.length === 1 || row.classes.some(cls => (cls.refundAmount ?? 0) > 0)) return;
  const amount = row.refundAmount ?? 0;
  if (amount > 0) dog.refundAmount = (dog.refundAmount ?? 0) + amount;
  if (row.refundedAt && (!dog.refundedAt || row.refundedAt > dog.refundedAt)) {
    dog.refundedAt = row.refundedAt;
  }
}

/** Stamp the row's refund onto its single class, so the class row can say it. */
function withRowRefund(row: MyEntry): EntryClass[] {
  const [only] = row.classes;
  if (row.classes.length !== 1 || only.refundAmount || !(row.refundAmount ?? 0)) return row.classes;
  return [
    {
      ...only,
      refundAmount: row.refundAmount ?? null,
      ...(row.refundedAt ? { refundedAt: row.refundedAt } : {}),
    },
  ];
}

function mergeRefund(order: OrderAccum, row: MyEntry): void {
  const amount = row.refundAmount ?? 0;
  if (amount > 0) order.refundAmount = (order.refundAmount ?? 0) + amount;
  if (row.refundedAt && (!order.refundedAt || row.refundedAt > order.refundedAt)) {
    order.refundedAt = row.refundedAt;
  }
}

/** Order-level grouping key: real registrations group by id; null-registration
 *  rows fall back to show+dog so multiple null-registration dogs never merge
 *  into one card (each still renders, per its own show+dog history). If
 *  either half of that fallback key is missing (partial/degraded offline
 *  replicated rows without a resolved showId or dogId yet), fall back further
 *  to the row's own id — an empty `dog::` key would otherwise collide across
 *  unrelated rows and silently merge them into one card. */
function orderKeyFor(row: MyEntry): string {
  // An open wait-list offer is never part of another order: the wait-list card
  // may stand in for it, and it must leave nothing behind when it does (MYK9-2811).
  if (row.classes.some(cls => cls.isOpenWaitlistOffer)) return `offer:${row.id}`;
  if (row.registrationId) return `reg:${row.registrationId}`;
  if (row.showId && row.dogId) return `dog:${row.showId}:${row.dogId}`;
  return `row:${row.id}`;
}

/**
 * Groups flat per-class-per-dog rows into one card per order.
 */
export function groupEntriesByOrder(rawEntries: MyEntry[], now: Date = new Date()): MyEntry[] {
  const orders = new Map<string, OrderAccum>();
  const orderKeys: string[] = [];

  for (const row of rawEntries) {
    const orderKey = orderKeyFor(row);
    let order = orders.get(orderKey);
    if (!order) {
      order = {
        registrationId: row.registrationId,
        showId: row.showId,
        showName: row.showName,
        isShowCancelled: Boolean(row.isShowCancelled),
        isShowClosedOut: Boolean(row.isShowClosedOut),
        isShowUnreadable: Boolean(row.isShowUnreadable),
        isShowHidden: Boolean(row.isShowHidden),
        showDate: row.showDate,
        showEndDate: row.showEndDate,
        location: row.location,
        confirmationNumber: row.confirmationNumber,
        paymentStatus: row.paymentStatus,
        paymentMethod: row.paymentMethod ?? null,
        entryCloseDate: row.entryCloseDate,
        entryCloseTime: row.entryCloseTime,
        entryWindowTimezone: row.entryWindowTimezone,
        allowClassChangesAfterClose: row.allowClassChangesAfterClose,
        allowSameDayMoveUps: row.allowSameDayMoveUps,
        submittedAt: row.submittedAt,
        lastUpdated: row.lastUpdated,
        refundAmount: null,
        dogsByDogId: new Map(),
        dogOrder: [],
      };
      orders.set(orderKey, order);
      orderKeys.push(orderKey);
    } else {
      if (row.submittedAt < order.submittedAt) order.submittedAt = row.submittedAt;
      if (row.lastUpdated > order.lastUpdated) order.lastUpdated = row.lastUpdated;
      order.confirmationNumber = order.confirmationNumber ?? row.confirmationNumber;
      order.isShowCancelled ||= Boolean(row.isShowCancelled);
      order.isShowClosedOut ||= Boolean(row.isShowClosedOut);
    }
    mergeRefund(order, row);

    let dog = order.dogsByDogId.get(row.dogId);
    if (!dog) {
      dog = {
        id: row.id,
        dogId: row.dogId,
        dogName: row.dogName,
        armband: row.armband,
        classes: [],
        entryStatus: row.entryStatus,
        entryStatusKind: row.entryStatusKind,
      };
      order.dogsByDogId.set(row.dogId, dog);
      order.dogOrder.push(row.dogId);
    } else {
      dog.entryStatusKind = dominantStatusKind(
        dog.entryStatus,
        dog.entryStatusKind,
        row.entryStatus,
        row.entryStatusKind
      );
      dog.entryStatus = dominantStatus(dog.entryStatus, row.entryStatus);
      dog.armband = dog.armband ?? row.armband;
    }
    dog.classes.push(...withRowRefund(row));
    mergeDogRefund(dog, row);
  }

  return orderKeys.map(key => {
    const order = orders.get(key)!;
    const dogs = order.dogOrder.map(dogId => order.dogsByDogId.get(dogId)!);
    const primary = dogs[0];
    const classes = dogs.flatMap(dog => dog.classes);
    const totalFee = classes.reduce((sum, cls) => sum + cls.fee, 0);
    let entryStatus = primary.entryStatus;
    let entryStatusKind = primary.entryStatusKind;
    for (const dog of dogs.slice(1)) {
      entryStatusKind = dominantStatusKind(
        entryStatus,
        entryStatusKind,
        dog.entryStatus,
        dog.entryStatusKind
      );
      entryStatus = dominantStatus(entryStatus, dog.entryStatus);
    }

    // Money is reconciled from the per-class ROWS, never from the first row's
    // status — see myEntryOrderBalance (exhibitor-money-clarity).
    const balance = buildOrderBalance(
      classes,
      {
        showId: order.showId,
        showName: order.showName,
        showDate: order.showDate,
        showEndDate: order.showEndDate,
        trialZones: trialZonesOf(classes),
        entryStatus,
        paymentStatus: order.paymentStatus,
        paymentMethod: order.paymentMethod,
      },
      now
    );

    const entry: MyEntry = {
      id: primary.id,
      registrationId: order.registrationId,
      showId: order.showId,
      showName: order.showName,
      isShowCancelled: order.isShowCancelled,
      isShowClosedOut: order.isShowClosedOut,
      isShowUnreadable: order.isShowUnreadable,
      isShowHidden: order.isShowHidden,
      showDate: order.showDate,
      showEndDate: order.showEndDate,
      location: order.location,
      dogName: primary.dogName,
      dogId: primary.dogId,
      armband: primary.armband,
      classes,
      dogs,
      totalFee,
      entryStatus,
      entryStatusKind,
      // `balance` is null when no class row has replicated yet or a money root
      // cannot be confirmed; keep the order's own top-level status/method as
      // the fallback so the card still renders safely.
      paymentStatus: balance?.paymentStatus ?? order.paymentStatus,
      paymentMethod: balance?.paymentMethod ?? order.paymentMethod,
      ...(balance ? { balance } : {}),
      refundAmount: order.refundAmount,
      ...(order.refundedAt ? { refundedAt: order.refundedAt } : {}),
      confirmationNumber: order.confirmationNumber,
      entryCloseDate: order.entryCloseDate,
      entryCloseTime: order.entryCloseTime,
      entryWindowTimezone: order.entryWindowTimezone,
      allowClassChangesAfterClose: order.allowClassChangesAfterClose,
      allowSameDayMoveUps: order.allowSameDayMoveUps,
      submittedAt: order.submittedAt,
      lastUpdated: order.lastUpdated,
    };
    return entry;
  });
}
