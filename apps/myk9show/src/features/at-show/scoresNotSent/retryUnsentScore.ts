/**
 * MYK9-3576: Try again for a refused score. A retry needs a live session, which cannot be had
 * offline past sign-in expiry, so the answer says why instead of failing silently. It is bounded
 * and aborted like the failed-write notice's (MYK9-2609): the sign-in lookup can back off for
 * tens of seconds, and an aborted retry never requeues. Offline with a live sign-in the requeue
 * still works, so there is no offline short-circuit here.
 */
import { TRY_AGAIN_TIMEOUT_MS } from '@/providers/failedWriteActions';
import { mutationManager } from '@/services/replication/sharedMutationManager';

const KEPT = 'It is still saved on this phone.';

/** Null when every write was put back in the queue, else what to tell the judge. */
export async function retryUnsentScore(ids: readonly string[]): Promise<string | null> {
  const retry = new AbortController();
  const timer = setTimeout(() => retry.abort(), TRY_AGAIN_TIMEOUT_MS);
  try {
    const results = await Promise.allSettled(
      ids.map(id => mutationManager.retryFailedMutation(id, retry.signal))
    );
    if (results.every(result => result.status === 'fulfilled')) return null;
  } finally {
    clearTimeout(timer);
  }
  if (navigator.onLine === false) {
    return `You're offline, so this score could not be tried again. ${KEPT} Try again when you're back online.`;
  }
  if (retry.signal.aborted) {
    return `Can't reach myK9Show right now, so this score could not be tried again. ${KEPT} Try again in a moment.`;
  }
  return `This score could not be tried again. ${KEPT} Check your sign-in or passcode, then try again.`;
}
