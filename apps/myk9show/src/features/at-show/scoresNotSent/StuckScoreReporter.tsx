/**
 * Tells the operator's phone when a score will not save (MYK9-2402). Renders nothing.
 *
 * Only while this device is signed in, online and reachable does the watcher below exist at
 * all: offline (the judge is expected to keep scoring), unreachable or signed out it is
 * unmounted, so it reads no device storage per save and its online-time clock starts over when
 * the link returns. A score unsent for more than 10 minutes of online time is reported, and the
 * incident counts as reported only when the server took it (incidentReports.ts): a refusal
 * or error retries 5, 15, then 30 minutes later while the score is still stuck. The report
 * itself never throws (showDayProblem.ts).
 */
import { useEffect, useRef, useState } from 'react';
import { useAuthContext } from '@/hooks/useAuthContext';
import { useIsOnline } from '@/hooks/useNetworkStatus';
import { useUnsentWorkState } from '@/hooks/useUnsentWork';
import { useServerReachable } from '@/lib/serverReachability';
import {
  attemptReport,
  newIncidentReport,
  type IncidentReport,
} from '@/services/observability/incidentReports';
import { reportShowDayProblem } from '@/services/observability/showDayProblem';
import { showsWithStuckScores, type OnlineUnsentClock } from './stuckScores';

const CLOCK_MS = 30_000;

type Incidents = Map<string, IncidentReport>;

function StuckScoreWatcher({ incidents }: { incidents: Incidents }) {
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
    const stuck = showsWithStuckScores(work, unsentSince.current, Date.now());
    for (const showId of incidents.keys()) {
      if (!stuck.has(showId)) incidents.delete(showId);
    }
    for (const showId of stuck) {
      let incident = incidents.get(showId);
      if (!incident) {
        incident = newIncidentReport();
        incidents.set(showId, incident);
      }
      void attemptReport(incident, () => reportShowDayProblem('score_stuck', showId));
    }
  }, [work, status, clock, incidents]);

  return null;
}

export function StuckScoreReporter() {
  const { user } = useAuthContext();
  const online = useIsOnline();
  const reachable = useServerReachable();
  // Survives the watcher unmounting, so a brief offline spell does not forget an incident the
  // server already has.
  const [incidents] = useState<Incidents>(() => new Map());

  if (!user || !online || !reachable) return null;
  return <StuckScoreWatcher incidents={incidents} />;
}
