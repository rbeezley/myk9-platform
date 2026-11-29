import type { MutationManager } from '@myk9/replication';
import { toast } from 'sonner';
import { isPersistedAuthSessionExpired } from '@/services/database/persistedAuthUserId';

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
  { ok: true } | { ok: false; message: string; remainingIds: string[]; resolvedIds: string[] };

export const TRY_AGAIN_NEEDS_SESSION_MESSAGE =
  'Try again needs a live sign-in. Reconnect to the internet and sign in again, then try again. You can still discard this change now.';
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

/** Run one queue call per id and split the ids by whether their call worked. */
async function perId(
  ids: string[],
  run: (id: string) => Promise<void>,
  failureMessage: string
): Promise<FailedWriteOutcome> {
  const results = await Promise.allSettled(ids.map(run));
  const remainingIds = ids.filter((_id, index) => results[index]?.status === 'rejected');
  if (remainingIds.length === 0) return { ok: true };
  return {
    ok: false,
    message: failureMessage,
    remainingIds,
    resolvedIds: ids.filter(id => !remainingIds.includes(id)),
  };
}

export async function tryAgainFailedWrites(
  queue: FailedWriteQueue,
  ids: string[]
): Promise<FailedWriteOutcome> {
  // Offline with an expired token, the live sign-in lookup retries a refresh with backoff and
  // holds both buttons for tens of seconds. Answer from the stored session instead.
  if (isOffline() && isPersistedAuthSessionExpired()) {
    return {
      ok: false,
      message: TRY_AGAIN_NEEDS_SESSION_MESSAGE,
      remainingIds: ids,
      resolvedIds: [],
    };
  }
  return perId(
    ids,
    id => queue.retryFailedMutation(id),
    isOffline()
      ? TRY_AGAIN_NEEDS_SESSION_MESSAGE
      : 'This change could not be sent again. Check your sign-in and connection, then try again.'
  );
}

export async function discardFailedWrites(
  queue: FailedWriteQueue,
  ids: string[]
): Promise<FailedWriteOutcome> {
  return perId(ids, id => queue.discardFailedMutation(id), DISCARD_FAILED_MESSAGE);
}
