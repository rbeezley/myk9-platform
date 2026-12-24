import { useEffect } from 'react';
import { dropSignedOutDevicePush } from '@/services/notifications/releaseDevicePush';

/** MYK9-3447: retries on start an unsubscribe that sign-out could not finish. */
export function useDropSignedOutDevicePush(): void {
  useEffect(() => {
    void dropSignedOutDevicePush();
  }, []);
}
