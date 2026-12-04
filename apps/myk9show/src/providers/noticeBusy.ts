/**
 * One action in flight per notice (MYK9-2359): Try again and Discard never run together on the
 * same failed write. While either runs, both buttons are off. Try again is bounded by
 * TRY_AGAIN_TIMEOUT_MS (MYK9-2609), so Discard is unavailable for at most a few seconds; a click
 * on a busy button is ignored, never queued.
 */
const running = new Set<string>();
const busyListeners = new Set<() => void>();

function notifyBusy(): void {
  busyListeners.forEach(listener => listener());
}

/** Is this notice's button off? Both buttons are off while either action runs. */
export function isNoticeBusy(noticeId: string | undefined): boolean {
  return noticeId !== undefined && running.has(noticeId);
}

async function runExclusive(noticeId: string, work: () => Promise<void>): Promise<void> {
  if (running.has(noticeId)) return;
  running.add(noticeId);
  notifyBusy();
  try {
    await work();
  } finally {
    running.delete(noticeId);
    notifyBusy();
  }
}

/** Run Try again unless this notice already has an action running. */
export const runNoticeAction = runExclusive;

/** Run Discard unless this notice already has an action running. */
export const runNoticeDiscard = runExclusive;

export function subscribeNoticeBusy(listener: () => void): () => void {
  busyListeners.add(listener);
  return () => busyListeners.delete(listener);
}
