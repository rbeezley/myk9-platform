/**
 * One action in flight per notice (MYK9-2359): Try again and Discard never run together on the
 * same failed write. A Discard pressed while Try again is still waiting does not drop the click:
 * it waits for that Try again, which is already bounded by TRY_AGAIN_TIMEOUT_MS (MYK9-2609), then
 * discards whatever is still failed. Meanwhile Discard shows its busy state, and both buttons are
 * off while Discard is pending or running.
 */
export type NoticeActionKind = 'action' | 'cancel';

const tryAgainRuns = new Map<string, Promise<void>>();
const discardRuns = new Set<string>();
const busyListeners = new Set<() => void>();

function notifyBusy(): void {
  busyListeners.forEach(listener => listener());
}

/** Is this button off? Discard only while a Discard is pending; Try again while either is. */
export function isNoticeBusy(noticeId: string | undefined, kind: NoticeActionKind): boolean {
  if (noticeId === undefined) return false;
  if (kind === 'cancel') return discardRuns.has(noticeId);
  return tryAgainRuns.has(noticeId) || discardRuns.has(noticeId);
}

/** Run Try again unless this notice already has an action running. */
export async function runNoticeAction(noticeId: string, work: () => Promise<void>): Promise<void> {
  if (isNoticeBusy(noticeId, 'action')) return;
  const run = work();
  tryAgainRuns.set(
    noticeId,
    run.then(
      () => undefined,
      () => undefined
    )
  );
  notifyBusy();
  try {
    await run;
  } finally {
    tryAgainRuns.delete(noticeId);
    notifyBusy();
  }
}

/** Run Discard after any pending Try again on this notice has settled. */
export async function runNoticeDiscard(noticeId: string, work: () => Promise<void>): Promise<void> {
  if (discardRuns.has(noticeId)) return;
  discardRuns.add(noticeId);
  notifyBusy();
  try {
    const pending = tryAgainRuns.get(noticeId);
    if (pending) await pending;
    await work();
  } finally {
    discardRuns.delete(noticeId);
    notifyBusy();
  }
}

export function subscribeNoticeBusy(listener: () => void): () => void {
  busyListeners.add(listener);
  return () => busyListeners.delete(listener);
}
