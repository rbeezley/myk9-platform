import { createContext, useContext } from 'react';
import type { UnsentWorkState } from '@/hooks/useUnsentWork';

/**
 * The one unsent-work read the two app-wide score reporters share (MYK9-2947). Provided by
 * ScoreReporters, so a save or a poll tick scans the device queue once, not once per reporter.
 */
export const ReporterUnsentWorkContext = createContext<UnsentWorkState | null>(null);

export function useReporterUnsentWork(): UnsentWorkState {
  const state = useContext(ReporterUnsentWorkContext);
  if (!state) throw new Error('useReporterUnsentWork must be used inside ScoreReporters');
  return state;
}
