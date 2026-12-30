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

/** A row's part in settling a part-paid form. */
export interface FormDueShare {
  /** What this row adds to the balance. When a cart can settle it, whole fees: a row is in or out. */
  dueCents: number;
  /**
   * The online cart charges whole class fees and the server refuses a charge above what the form
   * owes (MYK9-3758). True when no classes the cart takes add up to exactly the balance ($20 due,
   * $30 classes), so the exhibitor pays the secretary.
   */
  noCart: boolean;
}

interface OwingRow {
  id: string;
  cents: number;
  cartTakes: boolean;
}

const totalCents = (rows: OwingRow[]) => rows.reduce((sum, row) => sum + row.cents, 0);

const byMembership = (ids: Set<string>) => (a: OwingRow, b: OwingRow) =>
  Number(ids.has(b.id)) - Number(ids.has(a.id));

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

/**
 * Each row's share of what its form still owes, for the forms that owe LESS than their pending
 * fees. Rows of any other form (nothing received, or a balance this viewer may not see) are absent
 * and keep their own fee.
 *
 * Pass every row of the read: one form can span several My Shows cards, and the shares add up to
 * the form's balance only when they are worked out once, together. A share is a way to add up, not
 * a claim about which class is paid. Desk money comes off the fees payable at the show first, then
 * off the online ones. The online debt sits on the very rows the cart is given, so a card never
 * shows a debt whose link is on another card.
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
    }),
    root => !root.deletedAt
  );

  const forms = new Map<string, { dueCents: number; atShow: OwingRow[]; online: OwingRow[] }>();
  for (const entry of rooted) {
    if (!entry.formId || entry.formDueCents == null) continue;
    if (entry.moneyRootUnresolved || entry.deletedAt || !isBalanceEligibleEntry(entry)) continue;
    const prompt = getEntryPaymentPrompt({
      paymentMethod: entry.paymentMethod,
      paymentStatus: entry.paymentStatus,
      totalFee: entry.totalFee,
    });
    if (prompt.kind === 'none') continue;
    const form = forms.get(entry.formId) ?? {
      dueCents: entry.formDueCents,
      atShow: [],
      online: [],
    };
    const bucket = prompt.kind === 'pay-at-show' ? form.atShow : form.online;
    bucket.push({
      id: entry.id,
      cents: feeCents(entry.totalFee),
      cartTakes: entry.cartTakes === true,
    });
    forms.set(entry.formId, form);
  }

  const shares = new Map<string, FormDueShare>();
  for (const { dueCents, atShow, online } of forms.values()) {
    const onlineCents = totalCents(online);
    if (dueCents >= totalCents(atShow) + onlineCents) continue;

    const onlineDue = Math.min(dueCents, onlineCents);
    const cart = rowsAddingUpTo(
      onlineDue,
      online.filter(row => row.cartTakes)
    );
    const share = (rows: OwingRow[], due: number) => {
      let left = due;
      for (const row of rows) {
        const rowDue = Math.min(left, row.cents);
        left -= rowDue;
        shares.set(row.id, { dueCents: rowDue, noCart: cart === null });
      }
    };
    share(atShow, dueCents - onlineDue);
    // The cart's rows first: they take the whole online balance and the rest owe nothing.
    share(cart ? [...online].sort(byMembership(cart)) : online, onlineDue);
  }
  return shares;
}
