import { useEffect } from 'react';
import { useAuthContext } from '@/hooks/useAuthContext';
import { restoreDevicePush } from '@/services/notifications/restoreDevicePush';
import { dismissRestorePushNotice } from '@/services/notifications/restorePushNotice';

/** MYK9-3555: gives the signed-in account back the push it had on this device. */
export function useRestoreDevicePush(): void {
  const { user } = useAuthContext();
  // A ringside passcode session is not an account and cannot hold a claim.
  const userId = user && !user.is_anonymous ? user.id : undefined;

  useEffect(() => {
    if (!userId) return;
    let settled = false;
    let running = false;
    const run = async () => {
      if (settled || running) return;
      running = true;
      try {
        settled = (await restoreDevicePush(userId)) === 'settled';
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
    void run();
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisible);
      dismissRestorePushNotice();
    };
  }, [userId]);
}
