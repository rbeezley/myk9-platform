import { useEffect, useState } from 'react';
import { deviceAccount, readDeskPaymentsOnDevice } from './deskPaymentDevice';
import { tallyDeskPayments, type DeskPaymentTally } from './deskPaymentTally';
import { DESK_PAYMENT_REREAD_EVENTS } from './useDeskPaymentsOnDevice';

export { deskPaymentTallyCount, type DeskPaymentTally } from './deskPaymentTally';

const LOADING: DeskPaymentTally = { status: 'loading' };

function sameTally(a: DeskPaymentTally, b: DeskPaymentTally): boolean {
  if (a.status !== 'ready' || b.status !== 'ready') return a.status === b.status;
  return (
    a.waiting === b.waiting &&
    a.needsAction === b.needsAction &&
    a.amount === b.amount &&
    a.others === b.others
  );
}

/** Keeps its identity while the counts do not change, so a printed report is not rebuilt. */
export function useShowDeskPaymentTally(showId: string | undefined): DeskPaymentTally {
  // Kept with the show it was read for, so another show's counts never answer for this one.
  const [stored, setStored] = useState<{ showId: string; tally: DeskPaymentTally } | null>(null);
  useEffect(() => {
    if (!showId) return undefined;
    let readNumber = 0;
    let live = true;
    const keep = (read: number, next: DeskPaymentTally) => {
      if (!live || read !== readNumber) return;
      setStored(current =>
        current?.showId === showId && sameTally(current.tally, next)
          ? current
          : { showId, tally: next }
      );
    };
    const reread = () => {
      const read = ++readNumber;
      readDeskPaymentsOnDevice().then(
        all => keep(read, tallyDeskPayments(all, showId, deviceAccount())),
        () => keep(read, { status: 'unknown' })
      );
    };
    reread();
    for (const name of DESK_PAYMENT_REREAD_EVENTS) window.addEventListener(name, reread);
    return () => {
      live = false;
      for (const name of DESK_PAYMENT_REREAD_EVENTS) window.removeEventListener(name, reread);
    };
  }, [showId]);
  return stored && stored.showId === showId ? stored.tally : LOADING;
}
