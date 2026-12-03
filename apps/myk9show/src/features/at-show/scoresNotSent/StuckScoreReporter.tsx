/**
 * Tells the operator's phone when a score will not save (MYK9-2402). Renders nothing.
 *
 * While this device is online, a score unsent for more than 10 minutes is reported once per
 * show per open incident: the show stays remembered until none of its scores is stuck, so
 * the 15-second reads and the 30-second clock never report it twice. Offline is not an
 * incident (the judge is expected to keep scoring), so nothing is evaluated or forgotten
 * then. The report itself never throws (showDayProblem.ts).
 */
import { useEffect, useRef, useState } from 'react';
import { useUnsentWorkState } from '@/hooks/useUnsentWork';
import { useServerReachable } from '@/lib/serverReachability';
import { reportShowDayProblem } from '@/services/observability/showDayProblem';
import { showsWithStuckScores } from './stuckScores';

const CLOCK_MS = 30_000;

export function StuckScoreReporter() {
  const { work, status } = useUnsentWorkState();
  const reachable = useServerReachable();
  const [clock, setClock] = useState(0);
  const reported = useRef(new Set<string>());

  useEffect(() => {
    const interval = setInterval(() => setClock(n => n + 1), CLOCK_MS);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    // An unread or failed read is not "nothing stuck", so it neither reports nor re-arms.
    if (status !== 'known' || !reachable || !navigator.onLine) return;
    const stuck = showsWithStuckScores(work, Date.now());
    for (const showId of reported.current) {
      if (!stuck.has(showId)) reported.current.delete(showId);
    }
    for (const showId of stuck) {
      if (reported.current.has(showId)) continue;
      reported.current.add(showId);
      void reportShowDayProblem('score_stuck', showId);
    }
  }, [work, status, reachable, clock]);

  return null;
}
