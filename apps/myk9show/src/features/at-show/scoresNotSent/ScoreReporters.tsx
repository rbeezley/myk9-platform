/**
 * Mounts the stuck-score and refused-score reporters (MYK9-2402, MYK9-2017). Renders nothing.
 *
 * Only while this device is signed in, online and reachable does anything below exist, so
 * offline, unreachable or signed out no device storage is read and both reporters' clocks and
 * state start over when the link returns. Both reporters need the same unsent-work snapshot, so
 * it is read once here and shared; each keeps its own reporting effect (MYK9-2947).
 */
import { useAuthContext } from '@/hooks/useAuthContext';
import { useIsOnline } from '@/hooks/useNetworkStatus';
import { useUnsentWorkState } from '@/hooks/useUnsentWork';
import { useServerReachable } from '@/lib/serverReachability';
import { RefusedScoreWatcher } from './RefusedScoreReporter';
import { ReporterUnsentWorkContext } from './reporterUnsentWork';
import { StuckScoreWatcher } from './StuckScoreReporter';

function SharedReporters() {
  const state = useUnsentWorkState();
  return (
    <ReporterUnsentWorkContext.Provider value={state}>
      <StuckScoreWatcher />
      <RefusedScoreWatcher />
    </ReporterUnsentWorkContext.Provider>
  );
}

export function ScoreReporters() {
  const { user } = useAuthContext();
  const online = useIsOnline();
  const reachable = useServerReachable();

  if (!user || !online || !reachable) return null;
  return <SharedReporters />;
}
