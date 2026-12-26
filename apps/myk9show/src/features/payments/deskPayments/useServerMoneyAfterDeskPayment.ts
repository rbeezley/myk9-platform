import { useCallback, useEffect } from 'react';
import type { UploadCompleteEventDetail } from '@myk9/replication';
import type { RecordedEnrollmentPayment } from '@/features/payments/showPaymentLedger';
import {
  enrollmentOfClientPayment,
  readEnrollmentMoney,
} from '@/services/database/deskPaymentServerState';
import { logger } from '@/services/LoggingService';
import { DESK_PAYMENT_TABLE } from './deskPaymentIds';

/**
 * MYK9-2479: once a saved desk payment is confirmed, the page shows the form as the server left
 * it: its status and totals, and each entry's own status after the server's cascade (an entry
 * the form paid stops offering Request payment). A queued payment's answer never reaches the
 * page, so the form is read again. Confirmed in the dialog, the caller asks by form; sent later
 * in the background, the upload names only the payment, so its form is looked up in the ledger.
 * When the read fails, the page's entries reload instead.
 */
export function useServerMoneyAfterDeskPayment(
  apply: (enrollmentId: string, money: RecordedEnrollmentPayment) => void,
  reloadEntries: (() => void) | undefined
): (enrollmentId: string) => void {
  const refresh = useCallback(
    (enrollmentId: string) => {
      readEnrollmentMoney(enrollmentId).then(
        money => apply(enrollmentId, money),
        (err: unknown) => {
          logger.warn(
            'Could not read the form after a desk payment',
            'secretary',
            {},
            err as Error
          );
          reloadEntries?.();
        }
      );
    },
    [apply, reloadEntries]
  );

  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<UploadCompleteEventDetail>).detail;
      const sent = (detail?.mutations ?? []).filter(m => m.tableName === DESK_PAYMENT_TABLE);
      for (const payment of sent) {
        enrollmentOfClientPayment(payment.rowId).then(
          enrollmentId => {
            if (enrollmentId) refresh(enrollmentId);
          },
          () => reloadEntries?.()
        );
      }
    };
    window.addEventListener('replication:upload-complete', handler);
    return () => window.removeEventListener('replication:upload-complete', handler);
  }, [refresh, reloadEntries]);

  return refresh;
}
