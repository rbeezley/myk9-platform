import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { notifications } from '@/lib/notifications';
import { useAuthContext } from '@/hooks/useAuthContext';
import { restoreDevicePush } from '@/services/notifications/restoreDevicePush';
import { dismissRestorePushNotice } from '@/services/notifications/restorePushNotice';
import {
  RING_ALERTS_STOPPED_TOAST_ID,
  clearRingAlertsOff,
} from '@/services/notifications/ringAlertsOffNotice';

const SETTINGS_PATH = '/account?section=notifications';

/** MYK9-3555: gives the signed-in account back the push it had on this device. */
export function useRestoreDevicePush(): void {
  const { user } = useAuthContext();
  // A ringside passcode session is not an account and cannot hold a claim.
  const userId = user && !user.is_anonymous ? user.id : undefined;
  const navigate = useNavigate();
  // `navigate` changes on every route change, which must not restart the restore.
  const navigateRef = useRef(navigate);
  useEffect(() => {
    navigateRef.current = navigate;
  });

  useEffect(() => {
    if (!userId) return;
    // Signed in again: the sign-in page has nothing left to say (MYK9-3817).
    clearRingAlertsOff();
    notifications.dismissById(RING_ALERTS_STOPPED_TOAST_ID);
    let active = true;
    let settled = false;
    let running = false;
    const run = async () => {
      if (settled || running) return;
      running = true;
      try {
        settled =
          (await restoreDevicePush(userId, () => navigateRef.current(SETTINGS_PATH))) === 'settled';
      } catch (error) {
        console.error('Could not restore push notifications:', error);
      } finally {
        running = false;
      }
    };
    const onOnline = () => void run();
    // Venue Wi-Fi can fail without the browser ever reading offline.
    const onVisible = () => {
      if (document.visibilityState === 'visible') void run();
    };
    // A slow first load can finish before the service worker is up.
    void run()
      .then(() => navigator.serviceWorker?.ready)
      .then(registration => (active && registration ? run() : undefined))
      .catch(() => undefined);
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      active = false;
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisible);
      dismissRestorePushNotice();
    };
  }, [userId]);
}
