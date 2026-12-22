import {
  RECONNECT_SYNC_JITTER_MS,
  reconnectJitterMs,
} from '@/features/show-live-sync/reconnectJitter';

/**
 * The sync pass owed after coming back online (MYK9-3340). A device holding unsent work runs it at
 * once, so a judge's queued scores are not held back; every other device waits its own random
 * share of the spread. Returns a cancel function.
 */
export function scheduleReconnectSync(
  run: () => void,
  getPendingCount: () => Promise<number>
): () => void {
  let done = false;
  const start = () => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    run();
  };
  // Armed first, so a queue read that never settles cannot lose the pass.
  const timer = setTimeout(start, reconnectJitterMs(RECONNECT_SYNC_JITTER_MS));
  getPendingCount().then(
    count => {
      if (count > 0) start();
    },
    // A queue that cannot be read may hold scores.
    start
  );
  return () => {
    done = true;
    clearTimeout(timer);
  };
}
