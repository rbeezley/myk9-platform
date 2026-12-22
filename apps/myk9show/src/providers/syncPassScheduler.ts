/**
 * Spaces out the UNTARGETED full sync passes ReplicationSyncProvider runs on its
 * own initiative (60s poll, tab becoming visible, realtime re-SUBSCRIBED), so an
 * idle tab costs almost nothing against the live database (MYK9-1054).
 *
 * Explicit requests (a user action, upload-complete, a realtime change nudge)
 * and scoped passes bypass this entirely: the scheduler's only clock is the last
 * full pass it launched itself, so frequent scoped syncs can never postpone the
 * poll.
 */

import {
  RECONNECT_SYNC_JITTER_MS,
  reconnectJitterMs,
} from '@/features/show-live-sync/reconnectJitter';

/** Minimum spacing between untargeted passes. */
export const UNTARGETED_PASS_MIN_GAP_MS = 15_000;

export interface SyncPassSchedulerOptions {
  /** Starts one full sync pass. */
  run: () => void;
  /**
   * Whether an untargeted pass may run now. Checked when a request arrives and
   * again when a delayed pass comes due. False (tab hidden) drops the request;
   * the visibility catch-up request covers it.
   */
  canRun: () => boolean;
  minGapMs?: number;
}

export interface SyncPassScheduler {
  /** Poll / visibility: run now if the gap has elapsed, else once it does. */
  requestUntargeted: () => void;
  /**
   * Realtime re-SUBSCRIBED: events may have been missed while the channel was
   * down, so a pass is owed, but never at once. A reconnect storm on a flapping
   * channel then collapses into one pass per gap instead of one per reconnect.
   * Delayed by the gap plus this device's random share of the reconnect spread
   * (not dropped), so a venue-wide reconnect does not come due on every device at
   * once (MYK9-3340). The 60s poll remains the backstop.
   */
  requestDeferred: () => void;
  dispose: () => void;
}

export function createSyncPassScheduler({
  run,
  canRun,
  minGapMs = UNTARGETED_PASS_MIN_GAP_MS,
}: SyncPassSchedulerOptions): SyncPassScheduler {
  let lastStartedAt = Number.NEGATIVE_INFINITY;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const schedule = (delayMs: number) => {
    if (timer) return; // coalesce into the pass already owed
    timer = setTimeout(() => {
      timer = null;
      // Space from the last pass THIS scheduler launched (a request may have fired since).
      const remaining = minGapMs - (Date.now() - lastStartedAt);
      if (remaining > 0) schedule(remaining);
      else fire();
    }, delayMs);
  };

  const fire = () => {
    if (!canRun()) return;
    lastStartedAt = Date.now();
    run();
  };

  return {
    requestUntargeted: () => {
      if (!canRun()) return;
      const elapsed = Date.now() - lastStartedAt;
      if (elapsed >= minGapMs) {
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        fire();
      } else {
        schedule(minGapMs - elapsed);
      }
    },
    requestDeferred: () => {
      schedule(minGapMs + reconnectJitterMs(RECONNECT_SYNC_JITTER_MS));
    },
    dispose: () => {
      if (timer) clearTimeout(timer);
      timer = null;
    },
  };
}
