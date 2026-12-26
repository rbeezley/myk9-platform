import type { DevicePayment } from './deskPaymentDevice';
import { isSendingOnItsOwn } from './deskPaymentState';

/**
 * MYK9-2480: how many cash and check payments for one show are saved on this device and not
 * confirmed. Counts only: no ledger lookup, so Show Desk and the Financial Report can show it
 * without asking the server anything.
 */
export type DeskPaymentTally =
  | { status: 'loading' }
  /** The device could not be read, which is never "none". */
  | { status: 'unknown' }
  | {
      status: 'ready';
      /** This account's payments still sending on their own. */
      waiting: number;
      /**
       * This account's payments whose automatic sending stopped, that the server refused, or that
       * wait behind a late entry whose save stopped.
       */
      needsAction: number;
      /** The dollars in `waiting` and `needsAction` together. */
      amount: number;
      /** Other accounts' payments for this show on this device. */
      others: number;
    };

export function tallyDeskPayments(
  all: readonly DevicePayment[],
  showId: string,
  me: string | null
): DeskPaymentTally {
  let waiting = 0;
  let needsAction = 0;
  let cents = 0;
  let others = 0;
  for (const payment of all) {
    if (payment.showId !== showId) continue;
    if (me === null || payment.ownerId !== me) {
      others += 1;
      continue;
    }
    if (isSendingOnItsOwn(payment)) waiting += 1;
    else needsAction += 1;
    cents += Math.round(payment.amount * 100);
  }
  return { status: 'ready', waiting, needsAction, amount: cents / 100, others };
}

/** Total payments the tally holds, or null while it is loading or unreadable. */
export function deskPaymentTallyCount(tally: DeskPaymentTally): number | null {
  return tally.status === 'ready' ? tally.waiting + tally.needsAction + tally.others : null;
}
