import { useCallback, useEffect, useRef, useState } from 'react';
import { ledgerHasClientPayment } from '@/services/database/show-payments';
import {
  DESK_PAYMENTS_CHANGED_EVENT,
  deviceAccount,
  readDeskPaymentsOnDevice,
  type DevicePayment,
} from './deskPaymentDevice';
import { isPaymentForForm } from './deskPaymentForm';
import { checkRefusedPayment, type RefusalCheck } from './sendDeskPayment';
import { announceDeskPaymentConfirmed } from './deskPaymentIds';

/** Queue events after which a form's saved payments may have changed. */
export const DESK_PAYMENT_REREAD_EVENTS = [
  DESK_PAYMENTS_CHANGED_EVENT,
  'replication:upload-complete',
  'replication:sync-failed',
] as const;

export interface DeskPaymentsOnDevice {
  /** `unknown`: the device could not be read, which is never "none". */
  status: 'loading' | 'ready' | 'unknown';
  /** The signed-in account's saved payments for this form. */
  mine: DevicePayment[];
  /** Other accounts' saved payments for this form, as a count only. */
  othersCount: number;
  /**
   * This account's payments that left the device while the form was open. `found`: the ledger has
   * it. `unknown`: the ledger could not be asked. One the ledger does not have was removed, not
   * sent, and is not listed.
   */
  confirmed: ConfirmedDeskPayment[];
  dismissConfirmed: (clientPaymentId: string) => void;
  /**
   * What the ledger says of each refused payment, by queue entry. Missing: still being asked. A
   * refused payment is offered for removal only once this says `not-recorded`.
   */
  refusalChecks: Readonly<Record<string, RefusalCheck>>;
  /** Asks the ledger again about one refused payment. */
  recheckRefusal: (payment: DevicePayment) => void;
}

export type ConfirmedDeskPayment = DevicePayment & { check: 'found' | 'unknown' };

async function checkLeft(payment: DevicePayment): Promise<ConfirmedDeskPayment | null> {
  try {
    return (await ledgerHasClientPayment(payment.clientPaymentId))
      ? { ...payment, check: 'found' }
      : null;
  } catch {
    return { ...payment, check: 'unknown' };
  }
}

/**
 * MYK9-2479: what this device holds for one entry form, re-read on mount and after every queue
 * event (a send, a failure, a new save, Try again, Remove), so a refused payment's line changes at
 * once and never keeps promising an automatic send.
 */
export function useDeskPaymentsOnDevice(
  enrollmentId: string | undefined,
  entryIds: readonly string[] = []
): DeskPaymentsOnDevice {
  // MYK9-2481: a form is also found by its entries, so a payment saved on a late entry before it
  // had a form shows on that entry's card, and on the form it joins.
  const entryKey = [...entryIds].sort().join(',');
  return useDeskPaymentsIn(
    enrollmentId || entryKey ? { kind: 'form', id: `${enrollmentId ?? ''}|${entryKey}` } : undefined
  );
}

/**
 * MYK9-2480: the same, for every entry form of one show (close-out, Show Desk, Financial Report).
 * Read from the device alone, by the show the payment was saved under, so a payment stays listed
 * even when the show's entries or schedule cannot load, or its form is gone.
 */
export function useShowDeskPaymentsOnDevice(showId: string | undefined): DeskPaymentsOnDevice {
  return useDeskPaymentsIn(showId ? { kind: 'show', id: showId } : undefined);
}

type DeskPaymentScope = { kind: 'form' | 'show'; id: string };

function inScope(scope: DeskPaymentScope, payment: DevicePayment): boolean {
  if (scope.kind === 'show') return payment.showId === scope.id;
  const [enrollmentId = '', entryKey = ''] = scope.id.split('|');
  return isPaymentForForm(payment, {
    enrollmentId,
    entryIds: entryKey ? entryKey.split(',') : [],
  });
}

function useDeskPaymentsIn(scope: DeskPaymentScope | undefined): DeskPaymentsOnDevice {
  const scopeKind = scope?.kind;
  const scopeId = scope?.id;
  const [status, setStatus] = useState<DeskPaymentsOnDevice['status']>('loading');
  const [mine, setMine] = useState<DevicePayment[]>([]);
  const [othersCount, setOthersCount] = useState(0);
  const [confirmed, setConfirmed] = useState<ConfirmedDeskPayment[]>([]);
  const [refusalChecks, setRefusalChecks] = useState<Record<string, RefusalCheck>>({});
  const lastMine = useRef<DevicePayment[]>([]);
  const readNumber = useRef(0);
  const asked = useRef(new Set<string>());

  // MYK9-2479: a refused payment is checked against the ledger as soon as it is read, so its line
  // never says "not recorded" (or offers Remove) before the ledger has said so. One the ledger
  // holds is settled by the check and comes back as confirmed.
  const askLedger = useCallback((payment: DevicePayment) => {
    asked.current.add(payment.mutationId);
    // A check that throws (the settle of a recorded payment failed) is `unknown`: Check again.
    void checkRefusedPayment(payment)
      .catch((): RefusalCheck => 'unknown')
      .then(check => setRefusalChecks(current => ({ ...current, [payment.mutationId]: check })));
  }, []);

  useEffect(() => {
    if (!scopeKind || !scopeId) return undefined;
    const current: DeskPaymentScope = { kind: scopeKind, id: scopeId };
    const apply = (read: number, all: DevicePayment[]) => {
      if (read !== readNumber.current) return;
      const me = deviceAccount();
      const inView = all.filter(p => inScope(current, p));
      const nextMine = inView.filter(p => me !== null && p.ownerId === me);
      const stillHere = new Set(inView.map(p => p.mutationId));
      const left = lastMine.current.filter(p => !stillHere.has(p.mutationId));
      lastMine.current = nextMine;
      setMine(nextMine);
      setOthersCount(inView.length - nextMine.length);
      setStatus('ready');
      for (const payment of nextMine) {
        if (payment.state === 'refused' && !asked.current.has(payment.mutationId)) {
          askLedger(payment);
        }
      }
      for (const payment of left) {
        void checkLeft(payment).then(result => {
          if (!result) return;
          // However it left (sent, or a refusal the ledger already held), the form's money is
          // read again from the server, once per form however many payments left.
          if (result.check === 'found') {
            announceDeskPaymentConfirmed(payment.enrollmentId, payment.clientPaymentId);
          }
          setConfirmed(current =>
            current.some(c => c.clientPaymentId === result.clientPaymentId)
              ? current
              : [...current, result]
          );
        });
      }
    };
    const reread = () => {
      const read = ++readNumber.current;
      readDeskPaymentsOnDevice().then(
        all => apply(read, all),
        () => {
          if (read === readNumber.current) setStatus('unknown');
        }
      );
    };
    reread();
    for (const name of DESK_PAYMENT_REREAD_EVENTS) window.addEventListener(name, reread);
    return () => {
      readNumber.current += 1;
      // Another form or show: what left this one's list is not news for the next.
      lastMine.current = [];
      for (const name of DESK_PAYMENT_REREAD_EVENTS) window.removeEventListener(name, reread);
    };
  }, [scopeKind, scopeId, askLedger]);

  const dismissConfirmed = useCallback((clientPaymentId: string) => {
    setConfirmed(current => current.filter(p => p.clientPaymentId !== clientPaymentId));
  }, []);

  const recheckRefusal = useCallback(
    (payment: DevicePayment) => {
      setRefusalChecks(current => {
        const next = { ...current };
        delete next[payment.mutationId];
        return next;
      });
      askLedger(payment);
    },
    [askLedger]
  );

  return {
    status,
    mine,
    othersCount,
    confirmed,
    dismissConfirmed,
    refusalChecks,
    recheckRefusal,
  };
}
