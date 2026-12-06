import { createContext, useContext } from 'react';
import type { EnrollmentLedgerWithClassRefund } from '@/hooks/useEnrollmentLedgerActions';

/**
 * MYK9-2736: what Pulls needs to record a one-class desk refund. Entry Management provides it with
 * its own ledger, so the server's answer lands on the page's entries the same way a form payment
 * does. `canRecordPayments` is the server's record-payment rule (`can_record_show_payment`):
 * `undefined` while the caller's roles or the show's club are not known yet.
 */
export interface DeskRefundLedger {
  recordClassRefund: EnrollmentLedgerWithClassRefund['recordClassRefund'];
  canRecordPayments: boolean | undefined;
}

export const DeskRefundLedgerContext = createContext<DeskRefundLedger | null>(null);

/** Null outside Entry Management: Pulls then offers no refund it could not show the result of. */
export function useDeskRefundLedger(): DeskRefundLedger | null {
  return useContext(DeskRefundLedgerContext);
}
