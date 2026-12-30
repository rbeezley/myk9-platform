import { useEffect } from 'react';
import { notifications } from '@/lib/notifications';
import {
  dropSignedOutDevicePush,
  hasStoredAccount,
} from '@/services/notifications/releaseDevicePush';
import {
  RING_ALERTS_STOPPED_TOAST_ID,
  clearRingAlertsOff,
  readRingAlertsOff,
  ringAlertsWillStopText,
} from '@/services/notifications/ringAlertsOffNotice';

/** MYK9-3447: retries on start an unsubscribe that sign-out could not finish. */
export function useDropSignedOutDevicePush(): void {
  useEffect(() => {
    void dropSignedOutDevicePush();
  }, []);

  // MYK9-3817: sign-out reloads the page, so it is said on the page they land on.
  useEffect(() => {
    // A tick later: the toaster mounts after this hook and would miss it.
    const timer = window.setTimeout(() => {
      // A sign-out that failed leaves them signed in, and there is nothing to say.
      if (readRingAlertsOff() !== 'tell' || hasStoredAccount()) return;
      clearRingAlertsOff();
      notifications.info(ringAlertsWillStopText(), {
        id: RING_ALERTS_STOPPED_TOAST_ID,
        duration: Infinity,
        action: { label: 'OK', onClick: () => undefined },
      });
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);
}
