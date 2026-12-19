import { useEffect } from 'react';
import { toast } from 'sonner';
import { QUEUE_MAX_SIZE, QUEUE_WARNING_THRESHOLD } from '@myk9/replication';
import { mutationManager } from '@/services/replication/sharedMutationManager';
import { UNSENT_WORK_REFRESH_EVENTS } from './useUnsentWork';

export const QUEUE_BACKLOG_TOAST_ID = 'replication-queue-backlog';
export const QUEUE_BACKLOG_MESSAGE =
  'Everything is saved here. Connect to the internet when you can so these changes can be sent.';

const readQueueCount = () => mutationManager.getPendingCount();

type Band = 'ok' | 'backlog' | 'overflow';

/** `overflow` has its own louder notice, so at the limit this one steps aside. */
function bandFor(count: number): Band {
  if (count >= QUEUE_MAX_SIZE) return 'overflow';
  return count >= QUEUE_WARNING_THRESHOLD ? 'backlog' : 'ok';
}

/**
 * A calm, once-per-crossing note when the unsent list grows past the warning line (MYK9-3164).
 *
 * It never counts inside the save path. After a save, upload or any other list change it reads
 * the real count from the queue and compares the band with the last one it saw, so several
 * saves committing together cannot skip the crossing, and a read that finishes late cannot put
 * back an older band. When the list drains below the line the band resets, so growing past
 * the line again shows the note again.
 */
export function useQueueBacklogNotice(
  readCount: () => Promise<number> = readQueueCount,
  pollMs = 30000
): void {
  useEffect(() => {
    let cancelled = false;
    let latest = 0;
    let lastBand: Band = 'ok';

    const refresh = () => {
      const request = ++latest;
      readCount()
        .then(count => {
          if (cancelled || request !== latest) return;
          const band = bandFor(count);
          // Shown only on the way up from the ok band, so overflow back to backlog stays quiet.
          if (band === 'backlog' && lastBand === 'ok') {
            toast.info(QUEUE_BACKLOG_MESSAGE, { id: QUEUE_BACKLOG_TOAST_ID, duration: 20000 });
          }
          // Dismiss only a note that was shown, never on every healthy read.
          if (lastBand === 'backlog' && band !== 'backlog') toast.dismiss(QUEUE_BACKLOG_TOAST_ID);
          lastBand = band;
        })
        .catch(() => {
          // A failed read says nothing about the count; keep the last band and try again later.
        });
    };

    refresh();
    for (const name of UNSENT_WORK_REFRESH_EVENTS) window.addEventListener(name, refresh);
    const interval = setInterval(refresh, pollMs);
    return () => {
      cancelled = true;
      for (const name of UNSENT_WORK_REFRESH_EVENTS) window.removeEventListener(name, refresh);
      clearInterval(interval);
    };
  }, [readCount, pollMs]);
}
