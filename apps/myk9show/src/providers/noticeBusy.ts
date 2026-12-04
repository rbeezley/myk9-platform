/**
 * Actions in flight per notice (MYK9-2359, MYK9-2609). Try again and Discard never run together
 * on the same failed write, but only Discard is local: a slow Try again (no uplink) must never hold
 * Discard. So a running Try again turns off just itself, and a running Discard turns off both.
 */
export type NoticeActionKind = 'action' | 'cancel';

const running = new Map<string, Set<NoticeActionKind>>();
const discardCounts = new Map<string, number>();
const busyListeners = new Set<() => void>();

function setBusy(noticeId: string, kind: NoticeActionKind, busy: boolean): void {
  const kinds = running.get(noticeId) ?? new Set<NoticeActionKind>();
  if (busy) kinds.add(kind);
  else kinds.delete(kind);
  if (kinds.size === 0) running.delete(noticeId);
  else running.set(noticeId, kinds);
  busyListeners.forEach(listener => listener());
}

/** How many Discards have started on this notice; a Try again that finishes after one is stale. */
export function noticeDiscardCount(noticeId: string): number {
  return discardCounts.get(noticeId) ?? 0;
}

/** Is this button off? Discard only while a Discard runs; Try again while either runs. */
export function isNoticeBusy(noticeId: string | undefined, kind: NoticeActionKind): boolean {
  if (noticeId === undefined) return false;
  const kinds = running.get(noticeId);
  if (!kinds) return false;
  return kind === 'cancel' ? kinds.has('cancel') : kinds.size > 0;
}

/** Run `work` unless this button, or (for Try again) a Discard, is already running here. */
export async function runNoticeAction(
  noticeId: string,
  kind: NoticeActionKind,
  work: () => Promise<void>
): Promise<void> {
  if (isNoticeBusy(noticeId, kind)) return;
  if (kind === 'cancel') discardCounts.set(noticeId, noticeDiscardCount(noticeId) + 1);
  setBusy(noticeId, kind, true);
  try {
    await work();
  } finally {
    setBusy(noticeId, kind, false);
    // Release the counter once nothing is running on this notice. A Try again still waiting needs
    // it to see it went stale, so it is kept until that last action settles too.
    if (!running.has(noticeId)) discardCounts.delete(noticeId);
  }
}

export function subscribeNoticeBusy(listener: () => void): () => void {
  busyListeners.add(listener);
  return () => busyListeners.delete(listener);
}
