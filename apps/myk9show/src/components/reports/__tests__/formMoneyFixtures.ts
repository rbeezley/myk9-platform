import type { FormMoneyRow } from '@/features/financial/formMoney';
import type { FormMoneyRead } from '@/features/financial/formMoneyRead';

/** A form money row with every amount zero, for report tests. */
export function formRow(overrides: Partial<FormMoneyRow>): FormMoneyRow {
  return {
    formId: 'form',
    confirmationNumber: null,
    payerId: null,
    payerName: null,
    paymentStatus: 'paid',
    paymentMethod: null,
    entryIds: [],
    owedCents: 0,
    deskPaidCents: 0,
    deskRefundedCents: 0,
    deskCashCents: 0,
    deskCheckCents: 0,
    deskNoMethodCents: 0,
    cardCollectedCents: 0,
    cardRefundedCents: 0,
    cardOrderRefundedCents: 0,
    cardHeldCents: 0,
    clubRefundedCents: 0,
    markedPaidOnline: false,
    outstandingCents: 0,
    ...overrides,
  };
}

/** A whole money read holding these rows and nothing apart. */
export function formRead(
  rows: FormMoneyRow[],
  overrides: Partial<FormMoneyRead> = {}
): FormMoneyRead {
  return {
    rows,
    unmatchedRefundCents: 0,
    serviceFeeRefundedCents: 0,
    formlessEntryIds: [],
    classRefundEntryIds: [],
    ...overrides,
  };
}
