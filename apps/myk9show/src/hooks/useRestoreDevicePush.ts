import { useEffect } from 'react';
import { useAuthContext } from '@/hooks/useAuthContext';
import {
  dismissRestorePushNotice,
  restoreDevicePush,
} from '@/services/notifications/restoreDevicePush';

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
    void run();
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('online', onOnline);
      dismissRestorePushNotice();
    };
  }, [userId]);
}
