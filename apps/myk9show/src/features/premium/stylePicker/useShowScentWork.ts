import { useMemo } from 'react';
import { useTrialStore } from '@/store/trialStore';
import { isScentWork } from './catalog';

/** Whether a saved show has a scent work or nosework trial, from the synced trials. */
export function useShowScentWork(showId: string): boolean {
  const trials = useTrialStore(state => state.trials);
  return useMemo(
    () => isScentWork(trials.filter(t => t.showId === showId).map(t => t.trialType)),
    [trials, showId]
  );
}
