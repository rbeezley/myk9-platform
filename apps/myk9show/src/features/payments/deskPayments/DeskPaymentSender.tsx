import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useSignedInUserId } from './useDeskPayments';
import { listDeskPayments } from './deskPaymentStore';
import { onDeskPaymentRecorded, sendOwnDeskPayments } from './sendDeskPayment';

/** How often a waiting payment is tried again while the browser says it is online. */
export const DESK_RESEND_INTERVAL_MS = 30_000;

/**
 * MYK9-2479: sends the signed-in account's payments kept on this device, whatever page is
 * open: once the account is known, whenever the browser comes back online, and every 30
 * seconds while any wait (venue Wi-Fi with no internet never fires `online`). A payment kept
 * under another account waits here until that account signs in on this device.
 */
export function DeskPaymentSender(): null {
  const userId = useSignedInUserId();
  const queryClient = useQueryClient();
  const running = useRef(false);
  const signedIn = useRef(userId);
  useEffect(() => {
    signedIn.current = userId;
  }, [userId]);

  useEffect(
    () =>
      onDeskPaymentRecorded(event => {
        void queryClient.invalidateQueries({ queryKey: ['show-payments'] });
        if (event.showId) {
          void queryClient.invalidateQueries({ queryKey: ['show-payments', event.showId] });
        }
      }),
    [queryClient]
  );

  useEffect(() => {
    if (!userId) return undefined;
    const run = () => {
      if (running.current || navigator.onLine === false) return;
      const own = listDeskPayments().filter(r => r.ownerId === userId && r.refusal === null);
      if (own.length === 0) return;
      running.current = true;
      void sendOwnDeskPayments(() => signedIn.current, own).finally(() => {
        running.current = false;
      });
    };
    run();
    window.addEventListener('online', run);
    const timer = window.setInterval(run, DESK_RESEND_INTERVAL_MS);
    return () => {
      window.removeEventListener('online', run);
      window.clearInterval(timer);
    };
  }, [userId]);

  return null;
}
