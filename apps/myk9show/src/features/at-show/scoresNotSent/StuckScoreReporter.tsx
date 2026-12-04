/**
 * Tells the operator's phone when a score will not save (MYK9-2402). Renders nothing.
 *
 * Only while this device is signed in, online and reachable does the watcher below exist at
 * all: offline (the judge is expected to keep scoring), unreachable or signed out it is
 * unmounted, so it reads no device storage per save and its online-time clock starts over when
 * the link returns. A score unsent for more than 10 minutes of online, on-screen time is
 * reported once per show per app session, with no retry (stuckScores.ts). Time while the page
 * is hidden does not count, and when it returns nothing is reported until a queue read made
 * after the return still holds the score. A read while hidden still forgets a score that was
 * sent, so a new score on the same dog starts its own clock. The report itself never throws (showDayProblem.ts).
 */
import { useEffect, useRef, useState } from 'react';
import type { UnsentWork } from '@/services/replication/unsentWork';
import { useAuthContext } from '@/hooks/useAuthContext';
import { useIsOnline } from '@/hooks/useNetworkStatus';
import { useUnsentWorkState } from '@/hooks/useUnsentWork';
import { useServerReachable } from '@/lib/serverReachability';
import {
  reportStuckShows,
  setVisibleTime,
  showsWithStuckScores,
  startVisibleTime,
  visibleTimeAt,
  type OnlineUnsentClock,
  type VisibleTimeClock,
} from './stuckScores';

/** How often the ten-minute online criterion is re-checked when nothing in the queue changed. */
const CLOCK_MS = 30_000;

/** The test useSyncPassScheduler polls by: only a hidden page is off screen. */
const isPageVisible = () => document.visibilityState !== 'hidden';

function StuckScoreWatcher() {
  const { work, status } = useUnsentWorkState();
  const [clock, setClock] = useState(0);
  // Dies with this component: going offline or unreachable restarts the online clock.
  const unsentSince = useRef<OnlineUnsentClock>(new Map());
  // Started on mount (reading the clock during render is impure).
  const visibleTime = useRef<VisibleTimeClock | null>(null);
  // The queue read last evaluated, and the read held when the page came back on screen: that one
  // predates the return, so nothing is reported until a newer read replaces it.
  const lastRead = useRef<UnsentWork | null>(null);
  const staleRead = useRef<UnsentWork | null>(null);

  useEffect(() => {
    const visibleClock = startVisibleTime(Date.now(), isPageVisible());
    visibleTime.current = visibleClock;
    const interval = setInterval(() => setClock(n => n + 1), CLOCK_MS);
    const onVisibilityChange = () => {
      const visible = isPageVisible();
      const wasVisible = visibleClock.visibleSince !== null;
      setVisibleTime(visibleClock, Date.now(), visible);
      if (visible && !wasVisible) staleRead.current = lastRead.current;
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  useEffect(() => {
    // An unread or failed read is not "nothing stuck", so it neither reports nor re-arms.
    const visibleClock = visibleTime.current;
    if (status !== 'known' || !visibleClock) return;
    const stuck = showsWithStuckScores(
      work,
      unsentSince.current,
      visibleTimeAt(visibleClock, Date.now())
    );
    // Off screen the clock is paused and nothing is reported, but a read still settles which
    // scores are queued: one sent while hidden is forgotten, and a new score on that dog starts
    // from the paused time. The return is judged on a fresh read.
    if (!isPageVisible()) {
      lastRead.current = work;
      return;
    }
    if (staleRead.current !== null && work === staleRead.current) return;
    staleRead.current = null;
    lastRead.current = work;
    reportStuckShows(stuck);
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
