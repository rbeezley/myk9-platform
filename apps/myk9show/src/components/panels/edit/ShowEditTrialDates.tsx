import React from 'react';
import { formatTrialDate, formatTrialLabel } from '@myk9/core';
import { Button } from '@/components/ui/button';
import { useShowTrials } from '@/hooks/queries/useShowTrials';
import { mapDatabaseToTrial, type DbTrialWithShow } from '@/services/mappers/trialMappers';
import { useHasUnsavedShowEdits } from './unsavedShowEdits';

interface ShowEditTrialDatesProps {
  showId: string | undefined;
  /**
   * Opens the chosen trial's Edit Trial on Scheduling, where its day is (closing this sheet,
   * MYK9-3281). Without it (a host with no trial dialogs, such as a club's show list) the day
   * buttons are not offered.
   */
  onEditTrial?: ((trialId: string) => void) | undefined;
  /** Moves every trial together (MYK9-3282). Offered with two or more trials. */
  onMoveAll?: (() => void) | undefined;
}

/**
 * Trials & dates in Edit show: one link per trial to that trial's Edit Trial (MYK9-2375,
 * MYK9-3661). A trial is edited only there, so there is nothing to edit in this list.
 */
export const ShowEditTrialDates: React.FC<ShowEditTrialDatesProps> = ({
  showId,
  onEditTrial,
  onMoveAll,
}) => {
  // Leaving with unsaved edits would skip the wrapper's discard prompt, so the buttons wait.
  const hasChanges = useHasUnsavedShowEdits();
  // Replica-first read (offline-safe); soft-deleted trials are already excluded. Re-read each time
  // the sheet opens: a day moved or a trial deleted in Edit Trial must show here, not 5 minutes later.
  const {
    data: rows = [],
    isPending,
    isError,
    refetch,
  } = useShowTrials(onEditTrial ? (showId ?? null) : null, { refetchOnMount: 'always' });
  const trials = rows.map(row => mapDatabaseToTrial(row as unknown as DbTrialWithShow));
  const note = (text: string) => <p className="text-sm text-muted-foreground">{text}</p>;
  if (!onEditTrial) return note('Open the show to change its trials.');
  if (trials.length === 0) {
    if (isError) {
      return (
        <div role="alert" className="flex flex-col items-start gap-2">
          <p className="text-sm text-destructive">Could not load the trials.</p>
          <Button type="button" variant="outline" size="touch" onClick={() => void refetch()}>
            Try again
          </Button>
        </div>
      );
    }
    return note(isPending ? 'Loading trials…' : 'No trials to show yet.');
  }
  return (
    <div className="flex flex-col items-start gap-2">
      {onMoveAll && trials.length > 1 && (
        <>
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            disabled={hasChanges}
            aria-describedby={hasChanges ? 'trial-day-link-hint' : undefined}
            onClick={onMoveAll}
          >
            Move all trials
          </Button>
          <p className="pt-3 text-sm font-medium">Or change one trial</p>
        </>
      )}
      {trials.map(trial => {
        const label = formatTrialLabel({ name: trial.name, trialNumber: trial.trialNumber });
        const day = trial.trialDate ? formatTrialDate(trial.trialDate) : 'No date yet';
        return (
          <Button
            key={trial.id}
            type="button"
            variant="outline"
            className="h-auto min-h-11 whitespace-normal py-2 text-left"
            disabled={hasChanges}
            aria-describedby={hasChanges ? 'trial-day-link-hint' : undefined}
            onClick={() => onEditTrial(trial.id)}
          >
            {label} &middot; {day} &middot; Edit trial
          </Button>
        );
      })}
      {hasChanges && (
        <p id="trial-day-link-hint" className="text-sm text-muted-foreground">
          Save or cancel your changes first, then edit a trial.
        </p>
      )}
    </div>
  );
};
