/** The one on-screen message about alerts that could not be turned back on. */
import { notifications } from '@/lib/notifications';

// A new id each time: a toast re-raised under a dismissed one may not show.
let noticeId: string | undefined;
let notices = 0;

export function dismissRestorePushNotice(): void {
  if (noticeId) notifications.dismissById(noticeId);
}

export function raiseRestorePushNotice(
  description: string,
  action?: { label: string; onClick: () => void }
): void {
  dismissRestorePushNotice();
  noticeId = `restore-device-push-${++notices}`;
  notifications.warning('Ring alerts are off on this device', {
    id: noticeId,
    description,
    duration: Infinity,
    ...(action ? { action } : {}),
  });
}
