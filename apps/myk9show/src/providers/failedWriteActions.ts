import type { MutationManager } from '@myk9/replication';
import { toast } from 'sonner';

/**
 * MYK9-2359: the two answers to the "could not be sent" notice. The notice closes only when the
 * chosen action worked for every write it groups; otherwise it stays open, says why in plain
 * words, and (after a partial result) narrows to the writes that are still failed.
 *
 * Discard is local (the saved queue owner), so it works offline past sign-in expiry and on a
 * hotspot with no uplink. Try again sends the write to the server, so it needs a live session.
 */
type FailedWriteQueue = Pick<MutationManager, 'retryFailedMutation' | 'discardFailedMutation'>;

/** `note` says what the person should know although the notice closes (MYK9-2609). */
export type FailedWriteOutcome =
  | { ok: true; note?: string }
  | { ok: false; message: string; remainingIds: string[]; resolvedIds: string[] };

export const TRY_AGAIN_OFFLINE_MESSAGE = "You're offline. Try again when you're back online.";
export const TRY_AGAIN_UNREACHABLE_MESSAGE =
  "Can't reach myK9Show right now. Try again in a moment.";
/** How long Try again waits for the sign-in lookup and send before it answers "can't reach". */
export const TRY_AGAIN_TIMEOUT_MS = 6000;
export const DISCARD_FAILED_MESSAGE =
  'This change could not be discarded. Restart the app and try again.';
/** Discard found the write already back in the upload queue (a Try again got there first). */
export const DISCARD_ALREADY_SENT_MESSAGE =
  'This change was already being sent again, so it was not discarded.';
export const DISCARD_SOME_ALREADY_SENT_MESSAGE =
  'Some of these changes were already being sent again, so they were not discarded.';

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
    if (outcome.note) toast.info(outcome.note, { id: `${noticeId}:why` });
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

/**
 * Try again, bounded and cancellable (MYK9-2609). `cancel` is Discard taking over. On the bound
 * or on `cancel`, the retry is aborted, not just abandoned: `@myk9/replication` checks the signal
 * in the same transaction as the requeue, so a sign-in lookup that answers later can never put the
 * write back in the queue. The aborted calls settle at once, so the outcome is exact: a write
 * whose requeue had already committed counts as sent, the rest as still failed.
 */
export async function tryAgainFailedWrites(
  queue: FailedWriteQueue,
  ids: string[],
  cancel?: AbortSignal
): Promise<FailedWriteOutcome> {
  // A known-offline app never asks for the live session: offline, that lookup retries a token
  // refresh with backoff and holds the notice for tens of seconds. Say so at once instead.
  if (isOffline()) {
    return {
      ok: false,
      message: TRY_AGAIN_OFFLINE_MESSAGE,
      remainingIds: ids,
      resolvedIds: [],
    };
  }
  // Online with no uplink (a hotspot with no signal), the session lookup retries a token refresh
  // for tens of seconds. Stop the retry at the bound; the lookup itself may run on in the SDK, but
  // nothing waits on it and nothing is written after it. Nothing is cached, so a later Try again
  // simply tries again.
  const retry = new AbortController();
  const stop = () => retry.abort();
  cancel?.addEventListener('abort', stop, { once: true });
  if (cancel?.aborted) stop();
  const timer = setTimeout(stop, TRY_AGAIN_TIMEOUT_MS);
  try {
    const outcome = await perId(
      ids,
      id => queue.retryFailedMutation(id, retry.signal),
      'This change could not be sent again. Check your sign-in and connection, then try again.'
    );
    if (!outcome.ok && retry.signal.aborted) {
      return { ...outcome, message: TRY_AGAIN_UNREACHABLE_MESSAGE };
    }
    return outcome;
  } finally {
    clearTimeout(timer);
    cancel?.removeEventListener('abort', stop);
  }
}

/**
 * Discard each write. A write a Try again had already put back in the upload queue is not
 * discarded and will still be sent; the notice closes, since nothing is left failed, and says so.
 */
export async function discardFailedWrites(
  queue: FailedWriteQueue,
  ids: string[]
): Promise<FailedWriteOutcome> {
  const notRemoved: string[] = [];
  const outcome = await perId(
    ids,
    async id => {
      if ((await queue.discardFailedMutation(id)) === 'queued') notRemoved.push(id);
    },
    DISCARD_FAILED_MESSAGE
  );
  if (notRemoved.length === 0) return outcome;
  // Say which edits will still be sent even when another write could not be discarded.
  if (!outcome.ok) {
    return { ...outcome, message: `${outcome.message} ${DISCARD_SOME_ALREADY_SENT_MESSAGE}` };
  }
  return {
    ok: true,
    note:
      notRemoved.length === ids.length
        ? DISCARD_ALREADY_SENT_MESSAGE
        : DISCARD_SOME_ALREADY_SENT_MESSAGE,
  };
}
