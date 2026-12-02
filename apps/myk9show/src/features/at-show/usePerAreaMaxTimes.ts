/**
 * Whether a class times each area against its own max (AKC Scent Work, ASCA), which
 * decides how many inputs Set Max Time shows. One lookup for every host of
 * MaxTimeDialog (the ringside class card, the Show Desk scoresheet), so a fix to the
 * rule or the retry lands once. Each caller keeps its own presentation of `failed`.
 *
 * The sheet comes from the class's trial and show. On a cold device the class can
 * arrive before them, and `scoresheetKeyForClass` then falls back to the class name,
 * which cannot tell a multi-area sport from a single-area one. That is not an answer:
 * the lookup stays pending until both rows are here, and reruns when they arrive.
 */
import { useEffect, useState } from 'react';
import { scoresheetKeyForClass } from '@/pages/scoring/types';
import { replicatedShowsTable, replicatedTrialsTable } from '@/services/replication';

export type PerAreaLookup =
  { status: 'pending' | 'failed' } | { status: 'ready'; perArea: boolean };

export function usePerAreaMaxTimes(
  trialId: string | undefined,
  className: string | undefined,
  enabled: boolean,
  attempt: number,
  /** A class known to have one area needs no lookup: the sport cannot change its one input. */
  areaCount?: number | undefined
): PerAreaLookup {
  // Bumped when a trial or show row changes, so a lookup that found them missing reruns
  // (the answer it already holds stays, so an open dialog is not reset under the typist).
  const [replicaTick, setReplicaTick] = useState(0);
  const [result, setResult] = useState<({ key: string } & PerAreaLookup) | null>(null);
  const oneArea = areaCount === 1;
  const key = `${trialId ?? ''}|${className ?? ''}|${attempt}`;

  useEffect(() => {
    if (!enabled || oneArea) return;
    const bump = () => setReplicaTick(n => n + 1);
    const unsubscribeTrials = replicatedTrialsTable.subscribe(bump, { emitCurrent: false });
    const unsubscribeShows = replicatedShowsTable.subscribe(bump, { emitCurrent: false });
    return () => {
      unsubscribeTrials();
      unsubscribeShows();
    };
  }, [enabled, oneArea]);

  useEffect(() => {
    if (!enabled || oneArea || !trialId || !className) return;
    let cancelled = false;
    void (async () => {
      try {
        const trial = await replicatedTrialsTable.getTrialById(trialId);
        const show = trial?.showId ? await replicatedShowsTable.get(trial.showId) : null;
        // Not here yet: stay pending; the replica change above reruns this.
        if (cancelled || !trial || !show) return;
        const sheet = await scoresheetKeyForClass(trialId, className);
        if (cancelled) return;
        setResult({
          key,
          status: 'ready',
          perArea: sheet === 'AKC_SCENT_WORK' || sheet === 'ASCA_SCENT_DETECTION',
        });
      } catch {
        if (!cancelled) setResult({ key, status: 'failed' });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [enabled, oneArea, trialId, className, key, replicaTick]);

  if (oneArea) return { status: 'ready', perArea: false };
  return result?.key === key ? result : { status: 'pending' };
}
