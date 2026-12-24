import { useEffect } from 'react';
import { dropStaleDevicePush } from '@/services/notifications/releaseDevicePush';

/**
 * MYK9-3447: checks the push ownership rule on start, once the service worker
 * is ready, and on every reconnect.
 */
export function useDropSignedOutDevicePush(): void {
  useEffect(() => {
    const check = () => void dropStaleDevicePush();
    check();
    try {
      // A locked-down browser throws on access; this must not take the app down.
      void navigator.serviceWorker?.ready.then(check);
    } catch {
      // No worker, no push.
    }
    window.addEventListener('online', check);
    return () => window.removeEventListener('online', check);
  }, []);
}
