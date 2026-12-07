/**
 * Tells the secretary when the server refused a score this device saved (MYK9-2017). Renders
 * nothing. A second call after the refusal; the score and the queue are never touched.
 *
 * Mounted only while signed in, online and reachable, so it reads no device storage offline.
 * It reports on every read of the queue that holds a refused score of this session; each
 * refused version is sent once (refusedScoreReports.ts).
 */
import { useEffect } from 'react';
import { useAuthContext } from '@/hooks/useAuthContext';
import { useIsOnline } from '@/hooks/useNetworkStatus';
import { useUnsentWorkState } from '@/hooks/useUnsentWork';
import { useServerReachable } from '@/lib/serverReachability';
import { mutationManager } from '@/services/replication/sharedMutationManager';
import { hasRefusedScore, scoresToReport, sendRefusedScoreReports } from './refusedScoreReports';

function RefusedScoreWatcher() {
  const { work, status } = useUnsentWorkState();

  useEffect(() => {
    if (status !== 'known' || !hasRefusedScore(work)) return;
    let cancelled = false;
    // This session's own dead letters: only those are this caller's to report.
    mutationManager
      .getFailedMutations()
      .then(failed => {
        if (cancelled) return;
        sendRefusedScoreReports(scoresToReport(work, new Set(failed.map(m => m.id))));
      })
      .catch(() => {
        // Unread is not "nothing to report"; the next queue read tries again.
      });
    return () => {
      cancelled = true;
    };
  }, [work, status]);

  return null;
}

export function RefusedScoreReporter() {
  const { user } = useAuthContext();
  const online = useIsOnline();
  const reachable = useServerReachable();

  if (!user || !online || !reachable) return null;
  return <RefusedScoreWatcher />;
}
