/**
 * The rows an exhibitor balance counts, and how a form's own balance caps them (MYK9-3760).
 *
 * A part payment is recorded on the FORM, and every class on it stays `pending`, so summing the
 * pending fees tells an exhibitor who paid $60 of $90 that $90 is due. What the form still owes
 * (`form_due_cents`, see `formBalanceRule`) is the answer; the pending fees are only a ceiling on it.
 *
 * @module features/payments/formDue
 */

import { EntryStatus } from '@/types/show-registration-types';
import { buildMoneyAttribution, withResolvedMoneyRoots } from '@/features/financial/moneyRoot';
import { getEntryPaymentPrompt } from './entryPaymentPrompt';
import type { EntryBalanceSource } from './entryBalanceSummary';

/**
 * A show date limits the current-entry view, not whether an unpaid balance
 * exists. Past unpaid entries remain debt until they are paid or otherwise
 * settled; dropping them made both exhibitor money surfaces claim "paid in
 * full" after the show ended.
 */
export function isBalanceEligibleEntry(entry: EntryBalanceSource): boolean {
  return (
    entry.entryStatus === EntryStatus.ACCEPTED ||
    entry.entryStatus === EntryStatus.COMPLETED ||
    entry.entryStatus === EntryStatus.MOVE_UP_REQUESTED ||
    entry.entryStatus === EntryStatus.PENDING
  );
}

export function feeCents(feeDollars: number): number {
  return Math.max(0, Math.round(feeDollars * 100));
}

/**
 * A removed move-up destination leaves its source row marked `moved` even
 * though that source is the only remaining money row. Treat that orphan as
 * current so its fee remains visible; valid move-up chains still resolve to
 * the live destination and never enter this set.
 */
export function normalizeOrphanedMoveUpEntries(
  entries: EntryBalanceSource[]
): EntryBalanceSource[] {
  const orphanedIds = new Set(
    buildMoneyAttribution(entries.filter(entry => !entry.deletedAt))
      .unresolved.filter(issue => issue.problem === 'orphaned-supersession')
      .map(issue => issue.entryId)
  );
  if (orphanedIds.size === 0) return entries;
  return entries.map(entry =>
    orphanedIds.has(entry.id) ? { ...entry, entryStatus: EntryStatus.ACCEPTED } : entry
  );
}

/** A row's part in settling its form. */
export interface FormDueShare {
  /** What this row adds to the balance. When a cart can settle it, whole fees: a row is in or out. */
  dueCents: number;
  /**
   * The online cart charges whole class fees and the server refuses a charge above what the form
   * owes (MYK9-3758). True when no classes the cart takes add up to exactly the balance ($20 due,
   * $30 classes), and for a mail-in offer, so the exhibitor pays the secretary.
   */
  noCart: boolean;
  /** Not this viewer's debt at all (`EntryBalanceSource.owedByOther`): count nothing for the row. */
  owedByOther?: true;
}

interface OwingRow {
  id: string;
  cents: number;
  atShow: boolean;
  cartTakes: boolean;
}

const totalCents = (rows: OwingRow[]) => rows.reduce((sum, row) => sum + row.cents, 0);

/** Ids of rows whose fees add up to exactly `target`, or null when no set does. */
function rowsAddingUpTo(target: number, rows: OwingRow[]): Set<string> | null {
  const idsBySum = new Map<number, string[]>([[0, []]]);
  for (const row of rows) {
    for (const [sum, ids] of [...idsBySum]) {
      const next = sum + row.cents;
      if (next <= target && !idsBySum.has(next)) idsBySum.set(next, [...ids, row.id]);
    }
  }
  const ids = idsBySum.get(target);
  return ids ? new Set(ids) : null;
}

/** Put `due` on `rows` in order, each up to its own fee. */
function spread(
  shares: Map<string, FormDueShare>,
  rows: OwingRow[],
  due: number,
  noCart: boolean
): void {
  let left = due;
  for (const row of rows) {
    const dueCents = Math.min(left, row.cents);
    left -= dueCents;
    shares.set(row.id, { dueCents, noCart });
  }
}

/**
 * Share what the ordinary classes owe, when it is less than their fees. Desk money comes off the
 * fees payable at the show first. The online debt sits on the very rows the cart is given.
 */
function shareClasses(shares: Map<string, FormDueShare>, rows: OwingRow[], due: number): void {
  if (due >= totalCents(rows)) return;
  const online = rows.filter(row => !row.atShow);
  const onlineDue = Math.min(due, totalCents(online));
  const cart = rowsAddingUpTo(
    onlineDue,
    online.filter(row => row.cartTakes)
  );
  const inCart = online.filter(row => cart?.has(row.id));
  const notInCart = online.filter(row => !cart?.has(row.id));
  spread(shares, [...inCart, ...notInCart], onlineDue, cart === null);

  const atShow = rows.filter(row => row.atShow);
  spread(shares, atShow, due - onlineDue, cart === null);
}

/**
 * Each row's share of what its form still owes. A class is absent, and keeps its own fee, unless its
 * form owes LESS than the pending fees (nothing received, or a balance this viewer may not see).
 *
 * Pass every row of the read, or the shares will not add up to the form's balance. A share is a way
 * to add up, not a claim about which class is paid.
 *
 * An open wait-list offer on a form is always a mail-in one: `promote_waitlist_entry` puts only
 * those on a form, and checkout gives an online offer its form when it is paid. It is paid to the
 * club, so it never goes in a cart, whatever else the form owes. My Shows keeps it on a card of its
 * own, often hidden behind its wait-list place, so money received settles the ordinary classes
 * first, and what the offer still owes stays on the offer.
 */
export function formDueByEntryId(entries: EntryBalanceSource[]): Map<string, FormDueShare> {
  const rooted = withResolvedMoneyRoots(
    normalizeOrphanedMoveUpEntries(entries),
    (entry, root) => ({
      ...entry,
      paymentStatus: root.paymentStatus,
      paymentMethod: root.paymentMethod,
      totalFee: root.totalFee,
      cartTakes: root.cartTakes,
      formId: root.formId,
      formDueCents: root.formDueCents,
      owedByOther: root.owedByOther,
    }),
    root => !root.deletedAt
  );

  const shares = new Map<string, FormDueShare>();
  const forms = new Map<string, { dueCents: number; offers: OwingRow[]; classes: OwingRow[] }>();
  for (const entry of rooted) {
    if (!entry.formId) continue;
    if (entry.owedByOther) {
      shares.set(entry.id, { dueCents: 0, noCart: false, owedByOther: true });
      continue;
    }
    if (entry.moneyRootUnresolved || entry.deletedAt || !isBalanceEligibleEntry(entry)) continue;
    const prompt = getEntryPaymentPrompt({
      paymentMethod: entry.paymentMethod,
      paymentStatus: entry.paymentStatus,
      totalFee: entry.totalFee,
    });
    if (prompt.kind === 'none') continue;
    const form = forms.get(entry.formId) ?? {
      // A dog owner on someone else's form may not see its balance, so their class fee stands.
      dueCents: entry.formDueCents ?? Infinity,
      offers: [],
      classes: [],
    };
    (entry.isOpenOffer ? form.offers : form.classes).push({
      id: entry.id,
      cents: feeCents(entry.totalFee),
      atShow: prompt.kind === 'pay-at-show',
      cartTakes: entry.cartTakes === true,
    });
    forms.set(entry.formId, form);
  }

  for (const { dueCents, offers, classes } of forms.values()) {
    const offersDue = Math.min(dueCents, totalCents(offers));
    spread(shares, offers, offersDue, offersDue > 0);
    shareClasses(shares, classes, dueCents - offersDue);
  }
  return shares;
}
