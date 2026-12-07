import { useMemo, type ReactNode } from 'react';
import type { EnrollmentLedgerWithClassRefund } from '@/hooks/useEnrollmentLedgerActions';
import { useDeskPaymentRecordRight } from '@/components/shows/RegistrationWorkflow/PaymentStep/useCanRecordDeskPayment';
import { DeskRefundLedgerContext } from './deskRefundLedgerContext';

/** MYK9-2736: gives Pulls the page's ledger and the caller's right to record money on this show. */
export function DeskRefundLedgerProvider({
  ledger,
  clubId,
  children,
}: {
  ledger: EnrollmentLedgerWithClassRefund;
  clubId: string | undefined;
  children: ReactNode;
}) {
  const canRecordPayments = useDeskPaymentRecordRight(clubId);
  const value = useMemo(
    () => ({ recordClassRefund: ledger.recordClassRefund, canRecordPayments }),
    [ledger.recordClassRefund, canRecordPayments]
  );
  return (
    <DeskRefundLedgerContext.Provider value={value}>{children}</DeskRefundLedgerContext.Provider>
  );
}
