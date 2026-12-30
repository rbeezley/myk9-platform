import { useMemo } from 'react';
import { useUnsentWork } from '@/hooks/useUnsentWork';
import type { ScoringEntry } from '../types';

/** The listed dogs whose score on this device has not reached the server (MYK9-3833). */
export function useUnsentEntries(entries: readonly ScoringEntry[]) {
  const { scores } = useUnsentWork();
  return useMemo(() => {
    // A superseded version has nothing left to send.
    const states = new Map(
      scores.filter(s => s.state !== 'superseded').map(s => [s.entryId, s.state])
    );
    const unsent = entries.filter(entry => states.has(entry.entryId));
    return {
      unsent,
      unsentIds: new Set(unsent.map(entry => entry.entryId)),
      hasRefused: unsent.some(entry => states.get(entry.entryId) === 'refused'),
    };
  }, [entries, scores]);
}
