import { useEffect } from 'react';
import { dropSignedOutDevicePush } from '@/services/notifications/releaseDevicePush';

/**
 * MYK9-3447: checks the signed-out push rule on start, once the service worker
 * is ready, and on every reconnect.
 */
export function useDropSignedOutDevicePush(): void {
  useEffect(() => {
    const check = () => void dropSignedOutDevicePush();
    check();
    if ('serviceWorker' in navigator) void navigator.serviceWorker.ready.then(check);
    window.addEventListener('online', check);
    return () => window.removeEventListener('online', check);
  }, []);
}
