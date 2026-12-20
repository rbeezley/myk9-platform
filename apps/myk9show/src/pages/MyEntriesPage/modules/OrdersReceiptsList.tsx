/**
 * The orders list stage a My Shows dialog opens on when one show carries more
 * than one order (design D9).
 *
 * Shared by the receipt dialog and the edit dialog, because "which of my
 * orders?" is the same question in both places and answering it twice is how
 * the two start disagreeing about what an order is called. `mode` controls the
 * money column alone: editing an entry is not a money act, so the edit picker
 * states date, confirmation and dogs and nothing about what was paid.
 *
 * No payment chip renders here, on purpose — this page states money in words
 * (exhibitor-money-on-exception).
 *
 * Lives in its own file rather than inside `MyEntriesDialogs.tsx`, which is
 * within a few lines of the 500-line limit.
 *
 * @module MyEntriesPage/modules/OrdersReceiptsList
 */

import React from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { EntryReceiptOrder } from '@/features/payments/entryReceiptOrder';
import { formatPaymentCents, formatPaymentDate } from '@/features/payments/moneyPresentation';
import { formatShortCalendarDate } from '@/lib/format/dates';
import { PaymentStatus } from '@/types/show-registration-types';
import { getOrderOnlinePrompt, getOrderPayAtShowPrompt } from './myEntryOrderBalance';
import type { ShowMoneyKind } from './showMoneyState';
import { deriveSettledMoneyWord, settledMoneyFacts } from './settledMoneyWord';
import type { EntryClass, MyEntry } from './my-entries-types';

/** Statuses that mean the money for a row actually arrived (mirrors `myEntryOrderBalance`'s). */
const PAID_STATUSES: PaymentStatus[] = [
  PaymentStatus.PAID_ONLINE,
  PaymentStatus.PAID_BY_CHECK,
  PaymentStatus.PAID_BY_CASH,
];

/**
 * This class row's ground-truth payment status — see `EntryClass.rawPaymentStatus`.
 * Never folded against a sibling's balance (MYK9-495), so a genuinely paid row
 * stays paid even when another row on the same order still owes.
 */
function isPaidClass(cls: EntryClass): boolean {
  const status = cls.rawPaymentStatus ?? cls.paymentStatus;
  return status != null && PAID_STATUSES.includes(status);
}

/**
 * What has actually cleared on this order, summed from the ROWS whose own
 * payment status says so — never `order.totalFee - dueCents`. A class can be
 * excluded from `dueCents` for reasons that have nothing to do with payment
 * (withdrawn, moved, rejected), and that subtraction silently relabeled such a
 * row's fee as paid (Codex review on MYK9-804, PR #2578).
 */
function paidCentsForOrder(order: MyEntry): number {
  return order.classes.filter(isPaidClass).reduce((sum, cls) => sum + Math.round(cls.fee * 100), 0);
}

/**
 * The amount a Stripe order charged, for the per-payment chooser below.
 */
function formatOrderAmount(order: EntryReceiptOrder): string {
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: order.currency.toUpperCase(),
    }).format(order.amountCents / 100);
  } catch {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(
      order.amountCents / 100
    );
  }
}

export type OrdersPickerMode = 'receipt' | 'edit';

/** Every dog the order covers, in card order. */
function orderDogNames(order: MyEntry): string[] {
  return order.dogs.length > 0 ? order.dogs.map(dog => dog.dogName) : [order.dogName];
}

/**
 * What this order's money did, in words.
 *
 * The amount owed is read from the same balance the cart quotes — never
 * re-summed from class fees, which is how My Shows and My Payments start
 * stating two different numbers (exhibitor-money-clarity).
 *
 * A mixed order — one class already paid, a sibling still due — used to read
 * as a bare "$X due", the order's whole total, with no word for the part
 * that already cleared (MYK9-804 findability walk, 2026-09-27). Receipts is
 * the one place a payment stays confirmable once the show's own "paid"
 * banner has retired (past show, dismissed, or past its 14-day window —
 * `derivePaidStrip`), so silently folding a paid class into "due" here left
 * no reachable surface stating it was ever paid at all. The paid portion is
 * `paidCentsForOrder`, summed from the rows that actually cleared — never
 * `order.totalFee - dueCents`, which mislabels a withdrawn/moved class
 * excluded from `dueCents` for reasons unrelated to payment as "paid"
 * (Codex review on MYK9-804, PR #2578, discriminator-branches).
 */
function describeOrderMoney(order: MyEntry): string {
  const dueCents =
    getOrderOnlinePrompt(order).kind === 'finish-online'
      ? (order.balance?.onlineDueCents ?? Math.round(order.totalFee * 100))
      : 0;
  if (dueCents > 0) {
    const paidCents = paidCentsForOrder(order);
    return paidCents > 0
      ? `${formatPaymentCents(paidCents, 'USD')} paid · ${formatPaymentCents(dueCents, 'USD')} due`
      : `${formatPaymentCents(dueCents, 'USD')} due`;
  }
  if (order.paymentStatus === PaymentStatus.REFUNDED) return 'Refunded';
  // Cash or check still owed at the show is not "Paid" (MYK9-3287 review).
  if (getOrderPayAtShowPrompt(order).kind === 'pay-at-show') return 'Pay at show';
  // The show header's words for this one order: "Paid" only with a paid row,
  // so a waitlisted class that paid nothing reads as nothing due (MYK9-3287).
  return settledMoneyFacts(deriveSettledMoneyWord([order])).join(' · ');
}

/** The refund note for an order that carries one, else null. */
function describeOrderRefund(order: MyEntry): string | null {
  const amount = order.refundAmount ?? 0;
  if (amount <= 0 || !order.refundedAt) return null;
  const money = formatPaymentCents(Math.round(amount * 100), 'USD');
  const on = formatShortCalendarDate(order.refundedAt);
  return order.paymentStatus === PaymentStatus.PARTIAL_REFUND
    ? `Partial refund of ${money} on ${on}`
    : `Refunded ${money} on ${on}`;
}

/**
 * Every class the order covers, by name, deduplicated and in card order.
 *
 * MYK9-631 AC4: this is what replaced the 8-hex `order.id.slice(0, 8)`
 * fragment that used to label these rows. On the seeded exhibitor 63 of 65
 * rows read `A1090000` — a column that disambiguated nothing and that no
 * exhibitor could be expected to recognise. Dog names plus class names plus
 * the date are what the exhibitor actually chose between.
 */
function orderClassNames(order: MyEntry): string[] {
  return [...new Set(order.classes.map(classEntry => classEntry.name).filter(Boolean))];
}

export interface OrdersReceiptsListProps {
  orders: MyEntry[];
  mode: OrdersPickerMode;
  /**
   * The show group's one money state. `'unknown'` withholds every figure and
   * money word in this chooser: it is reached from the very notice that says
   * amounts are hidden, and it was printing "$45.00 · $45.00 due" underneath it
   * (MYK9-629 round 1). Defaults to `'unknown'` so a caller that forgets it
   * withholds rather than leaks.
   */
  moneyKind?: ShowMoneyKind | undefined;
  onSelect: (order: MyEntry) => void;
}

export const OrdersReceiptsList: React.FC<OrdersReceiptsListProps> = ({
  orders,
  mode,
  moneyKind = 'unknown',
  onSelect,
}) => (
  <ul className="space-y-2">
    {orders.map(order => {
      const dogs = orderDogNames(order).join(', ');
      const classNames = orderClassNames(order).join(', ');
      const submitted = formatShortCalendarDate(order.submittedAt);
      // `Juni · Interior Advanced, Exterior Excellent · entered Sep 16`. The
      // class list is dropped when the order carries none (a replication
      // window) rather than leaving a stranded separator.
      const rowLabel = [dogs, classNames, `entered ${submitted}`].filter(Boolean).join(' · ');
      const statesMoney = mode === 'receipt' && moneyKind !== 'unknown';
      const money = statesMoney ? describeOrderMoney(order) : null;
      const amount = statesMoney
        ? formatPaymentCents(Math.round(order.totalFee * 100), 'USD')
        : null;
      const refund = statesMoney ? describeOrderRefund(order) : null;
      return (
        <li key={order.id}>
          <Button
            type="button"
            variant="outline"
            className="min-h-11 w-full justify-between gap-3 text-left"
            // AC4 covers the screen-reader name too: the fragment was read
            // aloud AHEAD of the dog.
            aria-label={
              mode === 'receipt'
                ? money
                  ? `Receipt for ${rowLabel}, ${money}`
                  : `Receipt for ${rowLabel}`
                : `Change ${rowLabel}`
            }
            onClick={() => onSelect(order)}
          >
            {/* `truncate` hides the tail, and the tail is where two orders
                placed the same day for the same dog differ. The full string is
                in the accessible name; `title` puts it within reach of a
                sighted mouse user too. */}
            <span className="min-w-0 truncate" title={rowLabel}>
              {rowLabel}
            </span>
            {money && amount && (
              <span className="shrink-0 text-right">
                <span className="block font-medium">{amount}</span>
                <span className="block text-xs font-normal text-muted-foreground">{money}</span>
              </span>
            )}
          </Button>
          {refund && <p className="px-3 pt-1 text-sm text-muted-foreground">{refund}</p>}
        </li>
      );
    })}
  </ul>
);

export interface OrdersPickerDialogProps {
  open: boolean;
  mode: OrdersPickerMode;
  orders: MyEntry[];
  /** See `OrdersReceiptsListProps.moneyKind`. */
  moneyKind?: ShowMoneyKind | undefined;
  onSelect: (order: MyEntry) => void;
  onClose: () => void;
}

/** The list stage as a standalone dialog, for a picker that opens on its own. */
export const OrdersPickerDialog: React.FC<OrdersPickerDialogProps> = ({
  open,
  mode,
  orders,
  moneyKind,
  onSelect,
  onClose,
}) => (
  <Dialog open={open} onOpenChange={next => !next && onClose()}>
    <DialogContent>
      <DialogHeader>
        <DialogTitle>
          {mode === 'receipt' ? 'Receipts' : 'Which entry do you want to change?'}
        </DialogTitle>
        <DialogDescription>
          {mode === 'receipt'
            ? 'You entered this show more than once. Choose the entry whose receipt you need.'
            : 'You entered this show more than once. Choose the one you want to change.'}
        </DialogDescription>
      </DialogHeader>
      {/* A show entered through dozens of orders (the seeded exhibitor has 63
          at one show) must scroll inside the dialog, not past its bottom edge. */}
      <div className="max-h-[60vh] overflow-y-auto pr-1">
        <OrdersReceiptsList orders={orders} mode={mode} moneyKind={moneyKind} onSelect={onSelect} />
      </div>
      <div className="flex justify-end">
        <Button type="button" variant="outline" className="min-h-11" onClick={onClose}>
          Close
        </Button>
      </div>
    </DialogContent>
  </Dialog>
);

export interface StripeOrderChooserDialogProps {
  open: boolean;
  orders: EntryReceiptOrder[];
  onSelect: (orderId: string) => void;
  onClose: () => void;
}

/**
 * The SECOND picker the receipt path can need: one registration paid by more
 * than one Stripe order (a capacity split, or a wait-list promotion paid
 * later). Distinct from `OrdersReceiptsList`, which chooses between the
 * exhibitor's ORDER CARDS; this one chooses between payments against one card.
 *
 * Moved here from `MyEntriesDialogs.tsx` unchanged, so that file stays under
 * the 500-line limit once the card-level list stage lands beside it.
 */
export const StripeOrderChooserDialog: React.FC<StripeOrderChooserDialogProps> = ({
  open,
  orders,
  onSelect,
  onClose,
}) => (
  <Dialog open={open} onOpenChange={next => !next && onClose()}>
    <DialogContent>
      <DialogHeader>
        <DialogTitle>Choose a receipt</DialogTitle>
        <DialogDescription>
          This registration was paid in more than one order. Choose the payment receipt you need.
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-2">
        {orders.map(order => {
          // Date and amount, because a raw UUID tells the exhibitor nothing
          // about which of their two payments this is.
          // `paidOn`, not `createdAt`: capture can lag creation, and this
          // chooser sits one click from the My Payments row that shows
          // `paid_at ?? created_at`.
          const paidOn = order.paidOn ? formatPaymentDate(order.paidOn) : 'Date unavailable';
          const amount = formatOrderAmount(order);
          return (
            <Button
              key={order.id}
              variant="outline"
              className="min-h-11 w-full justify-between gap-3"
              aria-label={`Receipt for the ${amount} payment on ${paidOn}`}
              onClick={() => onSelect(order.id)}
            >
              <span className="truncate">{paidOn}</span>
              <span className="shrink-0 font-mono text-sm">{amount}</span>
            </Button>
          );
        })}
      </div>
      <div className="flex justify-end">
        <Button variant="outline" onClick={onClose}>
          Close
        </Button>
      </div>
    </DialogContent>
  </Dialog>
);
