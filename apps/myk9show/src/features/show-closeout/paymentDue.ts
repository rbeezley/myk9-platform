/**
 * MYK9-2552: entry forms that still owe money, as one line of what is left before a show closes.
 *
 * The count is the Entries list's own "Payment due" queue over the same entries read, so the line
 * and the list its link opens (`getShowPaymentDueHref`) cannot disagree. A read that did not
 * succeed is unknown: no count, and never "nothing owed".
 */
import type { WhatIsLeftLine } from './whatIsLeft';

export type PaymentDueRead =
  { status: 'loading' } | { status: 'failed' } | { status: 'read'; formCount: number };

export const PAYMENT_DUE_LOADING_TEXT = 'Checking payments';
export const PAYMENT_DUE_FAILED_TEXT = 'Could not check payments';

export function paymentDueText(formCount: number): string {
  return `${formCount} ${formCount === 1 ? 'entry form still owes' : 'entry forms still owe'} money`;
}

/** The line from the caller's read; `null` when the caller does not look. */
export function paymentDueLine(read: PaymentDueRead | undefined): WhatIsLeftLine | null {
  if (!read) return null;
  if (read.status !== 'read') {
    const loading = read.status === 'loading';
    return {
      key: 'payment-due',
      kind: 'payment-due',
      label: loading ? PAYMENT_DUE_LOADING_TEXT : PAYMENT_DUE_FAILED_TEXT,
      count: null,
      classIds: [],
      open: null,
      closeConcern: loading
        ? 'Payments are still being checked.'
        : 'Payments could not be checked, so whether money is still owed is unknown.',
    };
  }
  const text = paymentDueText(read.formCount);
  return {
    key: 'payment-due',
    kind: 'payment-due',
    label: text,
    count: read.formCount,
    classIds: [],
    open: read.formCount > 0,
    closeConcern: `${text}.`,
  };
}

/**
 * MYK9-2480: cash and check payments saved on this device and not confirmed. They are listed on
 * the close step itself, so the line has no link of its own. `undefined`: the caller does not look.
 */
export function deskPaymentsLine(count: number | null | undefined): WhatIsLeftLine | null {
  if (count === undefined) return null;
  if (count === null) {
    return {
      key: 'desk-payments',
      kind: 'desk-payments',
      label: 'Could not read payments saved on this device',
      count: null,
      classIds: [],
      open: null,
      closeConcern:
        'Payments saved on this device could not be read, so whether any are not confirmed is unknown.',
    };
  }
  const text = `${count} ${count === 1 ? 'payment' : 'payments'} saved on this device ${count === 1 ? 'is' : 'are'} not confirmed`;
  return {
    key: 'desk-payments',
    kind: 'desk-payments',
    label: text,
    count,
    classIds: [],
    open: count > 0,
    closeConcern: `${text}. See Payments saved on this device on Close the show.`,
  };
}
