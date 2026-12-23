import { useEffect, useState } from 'react';
import {
  fetchIncident,
  readSavedIncident,
  saveIncident,
  shouldWatchStatus,
  type Incident,
} from './incidentStatus';

const INCIDENT_POLL_MS = 2 * 60 * 1000;

export function useIncident(enabled: boolean = shouldWatchStatus()): Incident | null {
  const [incident, setIncident] = useState<Incident | null>(() =>
    enabled ? readSavedIncident() : null
  );

  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    const check = async () => {
      const next = await fetchIncident();
      if (stopped || next === undefined) return;
      saveIncident(next);
      setIncident(current =>
        current?.postedAt === next?.postedAt && current?.message === next?.message ? current : next
      );
    };
    const checkIfVisible = () => {
      if (document.visibilityState === 'visible') void check();
    };
    void check();
    const timer = setInterval(checkIfVisible, INCIDENT_POLL_MS);
    window.addEventListener('online', checkIfVisible);
    document.addEventListener('visibilitychange', checkIfVisible);
    return () => {
      stopped = true;
      clearInterval(timer);
      window.removeEventListener('online', checkIfVisible);
      document.removeEventListener('visibilitychange', checkIfVisible);
    };
  }, [enabled]);

  return incident;
}
