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

export function subscribeNoticeBusy(listener: () => void): () => void {
  busyListeners.add(listener);
  return () => busyListeners.delete(listener);
}

export function isNoticeBusy(noticeId: string | undefined): boolean {
  return noticeId !== undefined && busyNotices.has(noticeId);
}
