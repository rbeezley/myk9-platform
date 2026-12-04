/**
 * Tells the operator's phone when a score will not save (MYK9-2402). Renders nothing.
 *
 * Only while this device is signed in, online and reachable does the watcher below exist at
 * all: offline (the judge is expected to keep scoring), unreachable or signed out it is
 * unmounted, so it reads no device storage per save and its online-time clock starts over when
 * the link returns. A score unsent for more than 10 minutes of online time is reported once
 * per show per app session, with no retry (stuckScores.ts). The report itself never throws
 * (showDayProblem.ts).
 */
import { useEffect, useRef, useState } from 'react';
import { useAuthContext } from '@/hooks/useAuthContext';
import { useIsOnline } from '@/hooks/useNetworkStatus';
import { useUnsentWorkState } from '@/hooks/useUnsentWork';
import { useServerReachable } from '@/lib/serverReachability';
import { reportStuckShows, showsWithStuckScores, type OnlineUnsentClock } from './stuckScores';

/** How often the ten-minute online criterion is re-checked when nothing in the queue changed. */
const CLOCK_MS = 30_000;

function StuckScoreWatcher() {
  const { work, status } = useUnsentWorkState();
  const [clock, setClock] = useState(0);
  // Dies with this component: going offline or unreachable restarts the online clock.
  const unsentSince = useRef<OnlineUnsentClock>(new Map());

  useEffect(() => {
    const interval = setInterval(() => setClock(n => n + 1), CLOCK_MS);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    // An unread or failed read is not "nothing stuck", so it neither reports nor re-arms.
    if (status !== 'known') return;
    reportStuckShows(showsWithStuckScores(work, unsentSince.current, Date.now()));
  }, [work, status, clock]);

  return null;
}

export function StuckScoreReporter() {
  const { user } = useAuthContext();
  const online = useIsOnline();
  const reachable = useServerReachable();

  if (!user || !online || !reachable) return null;
  return <StuckScoreWatcher />;
}
