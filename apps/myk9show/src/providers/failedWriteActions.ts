import type { MutationManager } from '@myk9/replication';
import { toast } from 'sonner';

/**
 * MYK9-2359: the two answers to the "could not be sent" notice. The notice closes only when the
 * chosen action worked; otherwise it stays open and says why in plain words.
 *
 * Discard is local (the queue-owner guard), so it works offline past sign-in expiry. Try again
 * sends the write to the server, so it needs a live session.
 */
type FailedWriteQueue = Pick<MutationManager, 'retryFailedMutation' | 'discardFailedMutation'>;

export type FailedWriteOutcome = { ok: true } | { ok: false; message: string };

export const TRY_AGAIN_NEEDS_SESSION_MESSAGE =
  'Try again needs a live sign-in. Reconnect to the internet and sign in again, then try again. You can still discard this change now.';
export const DISCARD_FAILED_MESSAGE =
  'This change could not be discarded. Restart the app and try again.';

/** Close the notice on success; on failure leave it open and say why beside it. */
export function settleFailedWriteNotice(
  outcome: FailedWriteOutcome,
  closeNotice: () => void,
  noticeId: string
): void {
  if (outcome.ok) {
    closeNotice();
    return;
  }
  toast.error(outcome.message, { id: `${noticeId}:why` });
}

function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

export async function tryAgainFailedWrites(
  queue: FailedWriteQueue,
  ids: string[]
): Promise<FailedWriteOutcome> {
  const results = await Promise.allSettled(ids.map(id => queue.retryFailedMutation(id)));
  if (results.every(result => result.status === 'fulfilled')) return { ok: true };
  return {
    ok: false,
    message: isOffline()
      ? TRY_AGAIN_NEEDS_SESSION_MESSAGE
      : 'This change could not be sent again. Check your sign-in and connection, then try again.',
  };
}

export async function discardFailedWrites(
  queue: FailedWriteQueue,
  ids: string[]
): Promise<FailedWriteOutcome> {
  const results = await Promise.allSettled(ids.map(id => queue.discardFailedMutation(id)));
  return results.every(result => result.status === 'fulfilled')
    ? { ok: true }
    : { ok: false, message: DISCARD_FAILED_MESSAGE };
}
