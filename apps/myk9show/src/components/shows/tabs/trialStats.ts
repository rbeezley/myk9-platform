/** Per-trial counts the show page shows beside each trial. */
export interface TrialStats {
  classCount: number;
  entryCount: number | null;
  completedClasses: number;
  hasStarted?: boolean;
}
