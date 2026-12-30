/**
 * Row-level money reconciliation for a grouped My Shows order card.
 *
 * `groupEntriesByOrder` merges per-class rows into one card for DISPLAY. Money
 * must not be merged that way: assigning the order the first row's
 * `paymentStatus` is lossy and produced the "$150 due in the summary vs a Paid
 * card with no pay action" contradiction (exhibitor-money-clarity).
 *
 * Everything money-shaped on the card is derived here from the SAME per-class
 * rows, through the SAME `summarizeEntryBalances` selector the page summary and
 * My Payments use — including its eligibility rule (`isCurrentSummaryEntry`).
 * Re-implementing eligibility here is what let a withdrawn-but-pending sibling
 * make a card offer payment while the summary said $0 due.
 *
 * @module MyEntriesPage/modules/myEntryOrderBalance
 */

import { EntryStatus, PaymentStatus } from '@/types/show-registration-types';
import {
  isCurrentSummaryEntry,
  summarizeEntryBalances,
  UNKNOWN_ENTRY_BALANCE_SUMMARY,
  type EntryBalanceSource,
} from '@/features/payments/entryBalanceSummary';
import { normalizeOrphanedMoveUpEntries } from '@/features/payments/formDue';
import { buildMoneyAttribution, withResolvedMoneyRoots } from '@/features/financial/moneyRoot';
import {
  getEntryPaymentPrompt,
  type EntryPaymentPrompt,
} from '@/features/payments/entryPaymentPrompt';
import { buildFinishPaymentHref } from '@/features/payments/finishPaymentHref';
import type { EntryClass, MyEntry, MyEntryBalance } from './my-entries-types';

/** Statuses that mean the money actually arrived. */
const PAID_STATUSES: PaymentStatus[] = [
  PaymentStatus.PAID_ONLINE,
  PaymentStatus.PAID_BY_CHECK,
  PaymentStatus.PAID_BY_CASH,
];

/** Methods the exhibitor settles in person rather than online. */
const PAY_AT_SHOW_METHODS = new Set(['cash', 'check']);

/**
 * Raw `entries.payment_method` values that are NOT settled through the online
 * cart. Mirrors `getEntryPaymentPrompt`'s vocabulary, including its rule that a
 * null/unknown method is treated as online (a card entry pending its webhook).
 */
const NON_ONLINE_METHODS = new Set([
  ...PAY_AT_SHOW_METHODS,
  'waived',
  'secretary_paid',
  'group_payment',
]);

export interface OrderBalanceContext {
  showId: string;
  showName: string;
  showDate?: Date | undefined;
  showEndDate?: Date | undefined;
  /** The order's trial zones, so "show over" matches the card (MYK9-1607). */
  trialZones?: string[] | undefined;
  entryStatus: EntryStatus;
  paymentStatus: PaymentStatus;
  paymentMethod: string | null;
}

function toBalanceSources(classes: EntryClass[], ctx: OrderBalanceContext): EntryBalanceSource[] {
  return classes.map(cls => ({
    id: cls.id,
    movedFromEntryId: cls.movedFromEntryId,
    deletedAt: cls.deletedAt,
    showId: ctx.showId,
    showName: ctx.showName,
    showDate: ctx.showDate,
    showEndDate: ctx.showEndDate,
    trialZones: ctx.trialZones,
    entryStatus: cls.entryStatus ?? ctx.entryStatus,
    paymentStatus: cls.paymentStatus ?? ctx.paymentStatus,
    // `null` is meaningful here (an explicit unresolved-online payment) and
    // must not be overwritten by a paid sibling's method — only fall back
    // to the order context when the row never carried the field at all.
    paymentMethod: cls.paymentMethod !== undefined ? cls.paymentMethod : ctx.paymentMethod,
    totalFee: cls.fee,
    formDue: cls.formDue,
  }));
}

/**
 * Reconcile an order's payment status across the rows the selector counts.
 *
 * Precedence, deliberately conservative:
 *  1. any eligible row still PENDING -> PENDING (a partly paid order is not paid)
 *  2. a mix of refunded and paid rows -> PARTIAL_REFUND (a partial withdrawal;
 *     calling it "Paid" would expose a full-order receipt for money returned)
 *  3. all refunded -> REFUNDED
 *  4. otherwise a real paid status if present, else the first row's
 */
export function reconcileOrderPaymentStatus(eligible: EntryBalanceSource[]): PaymentStatus | null {
  if (eligible.length === 0) return null;
  if (eligible.some(source => source.paymentStatus === PaymentStatus.PENDING)) {
    return PaymentStatus.PENDING;
  }

  // A row can already carry PARTIAL_REFUND directly (not just a mix of
  // REFUNDED + paid rows) — check that before falling through to the paid
  // status, or a paid sibling silently wins and the card offers its receipt.
  if (eligible.some(source => source.paymentStatus === PaymentStatus.PARTIAL_REFUND)) {
    return PaymentStatus.PARTIAL_REFUND;
  }

  const refunded = eligible.filter(source => source.paymentStatus === PaymentStatus.REFUNDED);
  const paid = eligible.filter(source => PAID_STATUSES.includes(source.paymentStatus));
  if (refunded.length > 0) {
    if (paid.length > 0) return PaymentStatus.PARTIAL_REFUND;
    if (refunded.length === eligible.length) return PaymentStatus.REFUNDED;
  }

  return paid[0]?.paymentStatus ?? eligible[0].paymentStatus;
}

/**
 * Build the order's money slice from its per-class rows, or `null` when there
 * is nothing trustworthy to build from.
 *
 * Returning null matters during the documented partial-replication window: an
 * entry can render before its class relation arrives, leaving `classes: []`
 * while the top-level row still carries a fee and a pending status. A zeroed
 * balance would suppress the card's Payment Due and its recovery action while
 * the raw-row page summary still reported the debt — so callers keep their
 * top-level fallback instead.
 */
export function buildOrderBalance(
  classes: EntryClass[],
  ctx: OrderBalanceContext,
  now: Date = new Date()
): MyEntryBalance | null {
  const normalizedSources = normalizeOrphanedMoveUpEntries(toBalanceSources(classes, ctx));
  const sources = withResolvedMoneyRoots(
    normalizedSources,
    (entry, root) => ({
      ...entry,
      paymentStatus: root.paymentStatus,
      paymentMethod: root.paymentMethod,
      totalFee: root.totalFee,
    }),
    entry => !entry.deletedAt
  );
  if (sources.length === 0) return null;

  const moneyRootUnresolved =
    sources.some(source => !source.deletedAt && source.moneyRootUnresolved) ||
    buildMoneyAttribution(sources.filter(source => !source.deletedAt)).unresolved.some(
      issue => issue.problem === 'orphaned-supersession'
    );
  const trustworthySources = sources.filter(source => !source.moneyRootUnresolved);
  const hasDeletedKnownRoot = sources.some(
    source =>
      source.moneyRootUnresolved &&
      source.moneyRootEntryId !== source.id &&
      sources.some(root => root.id === source.moneyRootEntryId && root.deletedAt)
  );
  if (trustworthySources.length === 0 && !hasDeletedKnownRoot) return null;
  const eligible = trustworthySources.filter(source => isCurrentSummaryEntry(source, now));
  const summary =
    trustworthySources.length > 0
      ? summarizeEntryBalances(trustworthySources, now)
      : UNKNOWN_ENTRY_BALANCE_SUMMARY;
  const onlineShow = summary.onlineShowBalances[0];

  // The pay-at-show instruction must quote only the in-person portion and name
  // the method of the rows that actually carry it — a mixed cash+online order
  // previously told the exhibitor to bring the combined total in cash.
  const payAtShowSource = eligible.find(
    source =>
      source.paymentStatus === PaymentStatus.PENDING &&
      PAY_AT_SHOW_METHODS.has(source.paymentMethod ?? '')
  );

  // Reconcile status from `eligible` PLUS any row whose payment status is
  // already a settled fact — paid, refunded, or partial-refund — regardless
  // of entryStatus or whether the show is now in the past. A withdrawn class
  // commonly moves to a terminal entryStatus (CANCELLED/SCRATCHED) while its
  // paymentStatus becomes REFUNDED, and `isCurrentSummaryEntry` excludes
  // EVERY row once the show has ended — so a plain "keep refunded rows"
  // filter would itself drop a past paid sibling and misreport a
  // partially-refunded order as fully REFUNDED. A row merely defaulted to
  // PENDING with no real payment history (e.g. a rejected entry) is
  // deliberately excluded here unless it's also `eligible` — it never had a
  // settled status to reconcile. Amount-due totals (`summary` above) are
  // unaffected — they still run on the raw, unfiltered `sources` via
  // `isCurrentSummaryEntry`.
  const reconciliationSources = trustworthySources.filter(
    source =>
      isCurrentSummaryEntry(source, now) ||
      PAID_STATUSES.includes(source.paymentStatus) ||
      source.paymentStatus === PaymentStatus.REFUNDED ||
      source.paymentStatus === PaymentStatus.PARTIAL_REFUND
  );

  return {
    paymentStatus: reconcileOrderPaymentStatus(reconciliationSources) ?? ctx.paymentStatus,
    paymentMethod: payAtShowSource?.paymentMethod ?? ctx.paymentMethod,
    amountDueCents: summary.amountDueCents,
    onlineDueCents: summary.onlineDueCents,
    payAtShowDueCents: summary.payAtShowDueCents,
    payAtShowMethod: payAtShowSource?.paymentMethod ?? null,
    dueEntryIds: onlineShow?.displayEntryIds ?? onlineShow?.entryIds ?? [],
    paymentEntryIds: onlineShow?.entryIds ?? [],
    moneyRootUnresolved,
  };
}

/**
 * The card's ONLINE payment prompt, quoting only the online portion.
 *
 * Amounts come from the selector's eligible balances, so a withdrawn or
 * rejected sibling that is still "pending" never conjures a Finish Payment
 * action the page summary disagrees with.
 */
export function getOrderOnlinePrompt(entry: MyEntry): EntryPaymentPrompt {
  const balance = entry.balance;
  if (!balance) {
    return getEntryPaymentPrompt({
      paymentMethod: entry.paymentMethod,
      paymentStatus: entry.paymentStatus,
      totalFee: entry.totalFee,
    });
  }
  if (balance.onlineDueCents <= 0) return { kind: 'none' };
  return getEntryPaymentPrompt({
    paymentMethod: 'credit_card',
    paymentStatus: PaymentStatus.PENDING,
    totalFee: balance.onlineDueCents / 100,
  });
}

/**
 * The card's PAY-AT-SHOW instruction, quoting only the in-person portion.
 * Independent of the online prompt so a mixed-method order shows both truths.
 */
export function getOrderPayAtShowPrompt(entry: MyEntry): EntryPaymentPrompt {
  const balance = entry.balance;
  // Same partial-replication fallback as the online prompt: with no class rows
  // there is no balance to slice, and the entry's own pending cash/check
  // instruction must not vanish.
  if (!balance) {
    const prompt = getEntryPaymentPrompt({
      paymentMethod: entry.paymentMethod,
      paymentStatus: entry.paymentStatus,
      totalFee: entry.totalFee,
    });
    return prompt.kind === 'pay-at-show' ? prompt : { kind: 'none' };
  }
  if (balance.payAtShowDueCents <= 0) return { kind: 'none' };
  return getEntryPaymentPrompt({
    paymentMethod: balance.payAtShowMethod,
    paymentStatus: PaymentStatus.PENDING,
    totalFee: balance.payAtShowDueCents / 100,
  });
}

/**
 * Whether a row could still be settled through the ONLINE cart: pending, and
 * carrying a method the exhibitor pays online (or none yet). Used only for the
 * partial-replication recovery path below, where there is no balance to slice.
 */
function isOnlineRecoverableRow(
  row: { paymentStatus?: PaymentStatus | undefined; paymentMethod?: string | null | undefined },
  ctx: { paymentStatus: PaymentStatus; paymentMethod: string | null }
): boolean {
  const paymentStatus = row.paymentStatus ?? ctx.paymentStatus;
  if (paymentStatus !== PaymentStatus.PENDING) return false;
  const paymentMethod = row.paymentMethod !== undefined ? row.paymentMethod : ctx.paymentMethod;
  return !NON_ONLINE_METHODS.has(paymentMethod ?? '');
}

/**
 * Pay link for an order card, or `null` when no online cart can be built
 * safely. Targets ONLY the entry rows that actually owe an online balance —
 * never the whole order, which would re-charge paid rows or drag a pending
 * cash/check row into an online checkout.
 *
 * `null` (rather than a best-effort href) is the point: a cart missing the show
 * relation, or one that could only be filled with rows the exhibitor settles in
 * person, is not a recovery — it is a wrong charge. Callers render no action.
 */
export function buildOrderPaymentHref(entry: MyEntry): string | null {
  // A cart without a show is unresolvable; `showId` is '' when the show
  // relation has not replicated and the row carried no show_id.
  if (!entry.showId) return null;

  const dueIds = entry.balance?.paymentEntryIds ?? entry.balance?.dueEntryIds ?? [];
  if (dueIds.length > 0) return buildFinishPaymentHref(entry.showId, dueIds);
  // A balance that resolved to an EMPTY due list is authoritative: this order
  // owes nothing online, so there is nothing to recover.
  if (entry.balance) return null;

  // No balance at all — the documented partial-replication window. Recover
  // only from rows that are themselves online-payable.
  // EntryClass.id is the underlying entries-row id in useMyEntriesData.
  const ctx = { paymentStatus: entry.paymentStatus, paymentMethod: entry.paymentMethod ?? null };
  const recoverableIds = entry.classes
    .filter(cls => isOnlineRecoverableRow(cls, ctx))
    .map(cls => cls.id)
    .filter(Boolean);
  if (recoverableIds.length > 0) return buildFinishPaymentHref(entry.showId, recoverableIds);
  if (entry.classes.length > 0) return null;

  // No class rows at all: fall back to the entry row itself, still only when
  // the entry's own money is online-payable.
  return isOnlineRecoverableRow({}, ctx) ? buildFinishPaymentHref(entry.showId, [entry.id]) : null;
}
