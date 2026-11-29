import { useSyncExternalStore, type ReactNode } from 'react';

/**
 * One action in flight per notice (MYK9-2359): while either button of a notice is working, both
 * are off, so Try again and Discard can never run on the same failed write together.
 */
const busyNotices = new Set<string>();
const busyListeners = new Set<() => void>();

function setBusy(noticeId: string, busy: boolean): void {
  if (busy) busyNotices.add(noticeId);
  else busyNotices.delete(noticeId);
  busyListeners.forEach(listener => listener());
}

/** Run `work` unless this notice already has an action running. */
export async function runNoticeAction(noticeId: string, work: () => Promise<void>): Promise<void> {
  if (busyNotices.has(noticeId)) return;
  setBusy(noticeId, true);
  try {
    await work();
  } finally {
    setBusy(noticeId, false);
  }
}

function subscribeBusy(listener: () => void): () => void {
  busyListeners.add(listener);
  return () => busyListeners.delete(listener);
}

/**
 * A notice button whose dismissal the caller owns (MYK9-2359, MYK9-2357). Sonner closes a notice
 * after its own `cancel` button's click no matter what, and after an `action` click unless the
 * handler prevents it; a notice that must stay open after a refused or failed choice passes these
 * as elements instead, wearing sonner's own button attributes so they look the same.
 * With a `noticeId` the button is off while any action of that notice is running.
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
  const busy = useSyncExternalStore(subscribeBusy, () =>
    noticeId === undefined ? false : busyNotices.has(noticeId)
  );
  return (
    <button
      type="button"
      data-button
      {...(kind === 'action' ? { 'data-action': true } : { 'data-cancel': true })}
      disabled={busy}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
