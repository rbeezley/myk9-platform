/**
 * Tells the database this signed-in user has the app open (MYK9-3023), so /admin/health can show
 * how many people use myK9Show at once.
 *
 * INTENT: telemetry only. It never blocks or slows the user and never shows an error. It writes
 * one tiny upsert about every 2 minutes per open tab, only while the tab is visible and online,
 * and the first beat is delayed by a random amount so a room that opens the app together does not
 * hit the database in the same second. Telemetry yields to real work: at most one beat is in
 * flight, and consecutive failures (a struggling database) double the wait up to 8 minutes. Each beat names the show in the address bar (when there is one)
 * so the page can compare a show's peak with the people entered in it.
 */
import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { supabase } from '@/services/database/supabaseClient';
import { asTelemetryRead } from '@/services/database/requestScheduler/backgroundRead';
import { useAuthContext } from '@/hooks/useAuthContext';
import { logger } from '@/services/LoggingService';
import { startHeartbeatLoop } from '@/utils/heartbeatLoop';
import { showIdFromPath } from './presenceShow';

export const HEARTBEAT_INTERVAL_MS = 2 * 60_000;
export const HEARTBEAT_MAX_START_DELAY_MS = 30_000;
/** A beat pending this long is hung; the next tick may send a new one. */
export const HEARTBEAT_STALE_AFTER_MS = 60_000;
/** Longest wait between beats while the database keeps failing (MYK9-3222). */
export const HEARTBEAT_MAX_BACKOFF_MS = 8 * 60_000;

/** True for a healthy answer, false for a failure, null when nothing was attempted. */
async function sendHeartbeat(showId: string | null): Promise<boolean | null> {
  if (document.visibilityState !== 'visible' || navigator.onLine === false) return null;
  try {
    const { error } = await asTelemetryRead(
      supabase.rpc('record_app_heartbeat', showId ? { p_show_id: showId } : {})
    );
    if (error) logger.debug('App heartbeat failed', 'analytics', { error: error.message });
    return !error;
  } catch {
    // Non-critical telemetry: a dropped beat is just a gap.
    return false;
  }
}

export function useAppHeartbeat(random: () => number = Math.random): void {
  const { user } = useAuthContext();
  const userId = user?.id;
  const showIdRef = useRef<string | null>(null);
  const showId = showIdFromPath(useLocation().pathname);
  useEffect(() => {
    showIdRef.current = showId;
  }, [showId]);

  useEffect(() => {
    if (!userId) return;
    let lastSentAt = 0;
    const loop = startHeartbeatLoop({
      run: async () => {
        const outcome = await sendHeartbeat(showIdRef.current);
        // Only a beat that was really attempted resets the clock, so a hidden tick cannot delay the
        // beat that fires when the tab comes back.
        if (outcome !== null) lastSentAt = Date.now();
        return outcome;
      },
      baseMs: HEARTBEAT_INTERVAL_MS,
      maxMs: HEARTBEAT_MAX_BACKOFF_MS,
      staleAfterMs: HEARTBEAT_STALE_AFTER_MS,
      initialDelayMs: Math.floor(random() * HEARTBEAT_MAX_START_DELAY_MS),
      random,
    });
    // A tab brought back after sleeping beats again at once, unless it just did. Telemetry never
    // bypasses backoff.
    const onVisible = () => {
      if (
        document.visibilityState === 'visible' &&
        Date.now() - lastSentAt >= HEARTBEAT_INTERVAL_MS
      ) {
        loop.kick();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      loop.stop();
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [userId, random]);
}
