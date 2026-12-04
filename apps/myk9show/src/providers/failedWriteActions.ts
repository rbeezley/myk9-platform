import type { MutationManager } from '@myk9/replication';
import { toast } from 'sonner';

/**
 * MYK9-2359: the two answers to the "could not be sent" notice. The notice closes only when the
 * chosen action worked for every write it groups; otherwise it stays open, says why in plain
 * words, and (after a partial result) narrows to the writes that are still failed.
 *
 * Discard is local (the queue-owner guard), so it works offline past sign-in expiry. Try again
 * sends the write to the server, so it needs a live session.
 */
type FailedWriteQueue = Pick<MutationManager, 'retryFailedMutation' | 'discardFailedMutation'>;

export type FailedWriteOutcome =
  | { ok: true; discardedCount?: number }
  | {
      ok: false;
      message: string;
      remainingIds: string[];
      resolvedIds: string[];
      discardedCount?: number;
    };

export const TRY_AGAIN_OFFLINE_MESSAGE = "You're offline. Try again when you're back online.";
export const TRY_AGAIN_UNREACHABLE_MESSAGE =
  "Can't reach myK9Show right now. Try again in a moment.";
/** How long Try again waits for the sign-in lookup and send before it answers "can't reach". */
export const TRY_AGAIN_TIMEOUT_MS = 6000;
export const DISCARD_FAILED_MESSAGE =
  'This change could not be discarded. Restart the app and try again.';

/**
 * Close the notice on success. On failure leave it open and say why beside it; when some of
 * the writes did work, `narrowNotice` re-shows the same notice for only the ones that did not.
 */
export function settleFailedWriteNotice(
  outcome: FailedWriteOutcome,
  closeNotice: () => void,
  noticeId: string,
  narrowNotice?: (remainingIds: string[]) => void
): void {
  if (outcome.ok) {
    closeNotice();
    return;
  }
  if (outcome.resolvedIds.length > 0) narrowNotice?.(outcome.remainingIds);
  toast.error(outcome.message, { id: `${noticeId}:why` });
}

function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

/**
 * Run one queue call per id and split the ids by whether their call worked. A call that resolves
 * `false` found the write no longer failed (already requeued): it is resolved, but not counted
 * in `discardedCount`.
 */
async function perId(
  ids: string[],
  run: (id: string) => Promise<boolean | void>,
  failureMessage: string,
  countDiscards = false
): Promise<FailedWriteOutcome> {
  const results = await Promise.allSettled(ids.map(run));
  const remainingIds = ids.filter((_id, index) => results[index]?.status === 'rejected');
  const counted = countDiscards
    ? {
        discardedCount: results.filter(r => r.status === 'fulfilled' && r.value !== false).length,
      }
    : {};
  if (remainingIds.length === 0) return { ok: true, ...counted };
  return {
    ok: false,
    message: failureMessage,
    remainingIds,
    resolvedIds: ids.filter(id => !remainingIds.includes(id)),
    ...counted,
  };
}

export async function tryAgainFailedWrites(
  queue: FailedWriteQueue,
  ids: string[]
): Promise<FailedWriteOutcome> {
  // A known-offline app never asks for the live session: offline, that lookup retries a token
  // refresh with backoff and holds both buttons for tens of seconds. Say so at once instead.
  if (isOffline()) {
    return {
      ok: false,
      message: TRY_AGAIN_OFFLINE_MESSAGE,
      remainingIds: ids,
      resolvedIds: [],
    };
  }
  // Online with no uplink (a hotspot with no signal), the session lookup retries a token refresh
  // for tens of seconds. Bound this action, not the SDK: whichever answers first wins, and the
  // lookup may keep going harmlessly in the background. Nothing is cached, so a later Try again
  // simply tries again.
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<FailedWriteOutcome>(resolve => {
    timer = setTimeout(
      () =>
        resolve({
          ok: false,
          message: TRY_AGAIN_UNREACHABLE_MESSAGE,
          remainingIds: ids,
          resolvedIds: [],
        }),
      TRY_AGAIN_TIMEOUT_MS
    );
  });
  try {
    return await Promise.race([
      perId(
        ids,
        id => queue.retryFailedMutation(id),
        'This change could not be sent again. Check your sign-in and connection, then try again.'
      ),
      timedOut,
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export async function discardFailedWrites(
  queue: FailedWriteQueue,
  ids: string[]
): Promise<FailedWriteOutcome> {
  return perId(ids, id => queue.discardFailedMutation(id), DISCARD_FAILED_MESSAGE, true);
}
