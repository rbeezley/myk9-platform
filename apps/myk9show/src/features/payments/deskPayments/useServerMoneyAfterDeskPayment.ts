import { useEffect, useRef } from 'react';
import type { UploadCompleteEventDetail } from '@myk9/replication';
import type { RecordedEnrollmentPayment } from '@/features/payments/showPaymentLedger';
import {
  enrollmentsOfClientPayments,
  readEnrollmentsMoney,
} from '@/services/database/deskPaymentServerState';
import { logger } from '@/services/LoggingService';
import { DESK_PAYMENT_CONFIRMED_EVENT, DESK_PAYMENT_TABLE } from './deskPaymentIds';

/** Events that arrive together (one upload pass, several forms' lines) share one refresh. */
const COALESCE_MS = 50;

/**
 * MYK9-2479: once saved desk payments are confirmed, the page shows their forms as the server
 * left them: status and totals, and each entry's own status after the server's cascade (an entry
 * the form paid stops offering Request payment). A queued payment's answer never reaches the
 * page, so the forms are read again.
 *
 * One refresh path for every way a payment is confirmed: the dialog, a form's line seeing it leave
 * the device (sent, or a refusal the ledger already held), and an upload pass, which names only
 * the payments. They are gathered for a moment and refreshed together: forms named once, one
 * lookup and one read per table, one apply. When the read fails, the entries reload once. All of
 * it belongs to the show it was started for: switching shows drops what is pending or in flight.
 */
export function useServerMoneyAfterDeskPayment({
  showId,
  applyAll,
  reloadEntries,
}: {
  showId: string | undefined;
  applyAll: (money: ReadonlyMap<string, RecordedEnrollmentPayment>) => void;
  reloadEntries: (() => void) | undefined;
}): void {
  const latest = useRef({ applyAll, reloadEntries });
  useEffect(() => {
    latest.current = { applyAll, reloadEntries };
  }, [applyAll, reloadEntries]);

  useEffect(() => {
    if (!showId) return undefined;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const forms = new Set<string>();
    const payments = new Set<string>();
    // MYK9-2481: a payment on a late entry the page still shows without a form. Its form is new to
    // the page, so the entries are read again as well.
    let formlessConfirmed = false;

    const flush = async () => {
      timer = undefined;
      const formIds = [...forms];
      const paymentIds = [...payments];
      const reloadToo = formlessConfirmed;
      forms.clear();
      payments.clear();
      formlessConfirmed = false;
      try {
        const found = await enrollmentsOfClientPayments(paymentIds);
        const money = await readEnrollmentsMoney([...new Set([...formIds, ...found])]);
        if (live && money.size > 0) latest.current.applyAll(money);
        if (live && reloadToo) latest.current.reloadEntries?.();
      } catch (err) {
        logger.warn('Could not read forms after desk payments', 'secretary', {}, err as Error);
        if (live) latest.current.reloadEntries?.();
      }
    };
    const schedule = () => {
      if (timer === undefined) timer = setTimeout(() => void flush(), COALESCE_MS);
    };
    const onConfirmed = (event: Event) => {
      const detail = (event as CustomEvent<{ enrollmentId?: string; clientPaymentId?: string }>)
        .detail;
      if (detail?.enrollmentId) {
        forms.add(detail.enrollmentId);
      } else if (detail?.clientPaymentId) {
        payments.add(detail.clientPaymentId);
        formlessConfirmed = true;
      } else {
        return;
      }
      schedule();
    };
    const onUploaded = (event: Event) => {
      const detail = (event as CustomEvent<UploadCompleteEventDetail>).detail;
      const sent = (detail?.mutations ?? []).filter(m => m.tableName === DESK_PAYMENT_TABLE);
      if (sent.length === 0) return;
      for (const payment of sent) payments.add(payment.rowId);
      schedule();
    };
    window.addEventListener(DESK_PAYMENT_CONFIRMED_EVENT, onConfirmed);
    window.addEventListener('replication:upload-complete', onUploaded);
    return () => {
      live = false;
      if (timer !== undefined) clearTimeout(timer);
      window.removeEventListener(DESK_PAYMENT_CONFIRMED_EVENT, onConfirmed);
      window.removeEventListener('replication:upload-complete', onUploaded);
    };
  }, [showId]);
}
