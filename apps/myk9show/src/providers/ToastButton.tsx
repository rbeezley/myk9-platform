import { useSyncExternalStore, type ReactNode } from 'react';
import { TOAST_BUTTON_CLASSES } from '@/components/layout/toasterButtonClasses';
import { isNoticeBusy, subscribeNoticeBusy } from './noticeBusy';

/**
 * A notice button whose dismissal the caller owns (MYK9-2359). Sonner closes a notice
 * after its own `cancel` button's click no matter what, and after an `action` click unless the
 * handler prevents it; a notice that must stay open after a refused or failed choice passes these
 * as elements instead, wearing sonner's own button attributes so they look the same.
 * With a `noticeId` the button is off while its own action runs, and Try again also while a Discard runs.
 */
export function ToastButton({
  kind,
  onClick,
  noticeId,
  children,
}: {
  kind: 'action' | 'cancel';
  onClick: () => void;
  noticeId?: string;
  children: ReactNode;
}) {
  const busy = useSyncExternalStore(subscribeNoticeBusy, () => isNoticeBusy(noticeId, kind));
  return (
    <button
      type="button"
      data-button
      {...(kind === 'action' ? { 'data-action': true } : { 'data-cancel': true })}
      className={TOAST_BUTTON_CLASSES}
      disabled={busy}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
