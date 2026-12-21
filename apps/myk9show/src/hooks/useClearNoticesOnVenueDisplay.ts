import { useEffect } from 'react';
import { closeNoticesExceptHeld } from '@/utils/venueDisplayNotices';

/**
 * Closes the app's earlier system notifications when a venue display (the TV
 * board) opens or comes back into view (MYK9-3313).
 *
 * A push shown before the device started showing the board can stay in the
 * macOS Notification Center or the Windows Action Center, or on screen with the
 * macOS Alerts style, where anyone at the TV could read or click it. The
 * service worker keeps new pushes off a visible board and clears these when
 * the next push arrives (MYK9-3306); this clears them the moment the board is
 * up. Only the popups go: the inbox still has every alert unread. The neutral
 * "You have a new notice" one stays, as it carries no private text.
 *
 * Called by the board page itself, so it loads with the board and not in the
 * shell every page carries. A new venue display screen calls it too.
 *
 * Waits on `navigator.serviceWorker.ready`, which only settles once the app's
 * worker is active, so the call is a no-op where no worker runs.
 *
 * INTENT: a venue screen shows the show, never the person who opened it.
 */

function clearEarlierNotices(): void {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  void closeNoticesExceptHeld(async () => {
    const registration = await navigator.serviceWorker.ready;
    return registration.getNotifications();
  });
}

export function useClearNoticesOnVenueDisplay(): void {
  useEffect(() => {
    if (document.visibilityState === 'visible') clearEarlierNotices();

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') clearEarlierNotices();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, []);
}
