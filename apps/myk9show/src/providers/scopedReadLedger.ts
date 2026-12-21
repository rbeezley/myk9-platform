/**
 * When each scoped download last STARTED a read that then succeeded (MYK9-3338).
 *
 * A read that started after a change was committed already holds it, so a second
 * pass asked for the same change can be dropped. A judge's device asks twice for
 * every score: once for its own upload and once for the broadcast of it.
 * Times are `performance.now()`; a request with no `needsReadAfter` always reads.
 */
import type { UploadSyncTarget } from './ringsideUploadSyncTargets';

const lastReadStartedAt = new Map<string, number>();

const keyOf = (name: string, scopeId: string): string => `${name}:${scopeId}`;

export function noteScopedRead(name: string, scopeId: string, startedAt: number): void {
  const key = keyOf(name, scopeId);
  lastReadStartedAt.set(key, Math.max(startedAt, lastReadStartedAt.get(key) ?? 0));
}

/** The targets no successful read has answered yet. */
export function unreadTargets(targets: readonly UploadSyncTarget[]): UploadSyncTarget[] {
  return targets.filter(({ name, scopeId, needsReadAfter }) => {
    if (needsReadAfter === undefined) return true;
    const startedAt = lastReadStartedAt.get(keyOf(name, scopeId));
    return startedAt === undefined || startedAt <= needsReadAfter;
  });
}

/** Queue a target behind the running pass, keeping the stricter of two requests for it. */
export function queueTarget(queue: Map<string, UploadSyncTarget>, target: UploadSyncTarget): void {
  const key = keyOf(target.name, target.scopeId);
  const queued = queue.get(key);
  // A request with no `needsReadAfter` is the strictest: it always reads.
  const queuedIsStricter =
    queued &&
    (queued.needsReadAfter === undefined ||
      (target.needsReadAfter !== undefined && queued.needsReadAfter >= target.needsReadAfter));
  if (!queuedIsStricter) queue.set(key, target);
}

/** Test seam: forget every read. */
export function resetScopedReadLedger(): void {
  lastReadStartedAt.clear();
}
