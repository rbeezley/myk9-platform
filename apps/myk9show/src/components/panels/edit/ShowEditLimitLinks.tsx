import React from 'react';
import { Link } from 'react-router-dom';
import { formatTrialLabel } from '@myk9/core';
import { Button } from '@/components/ui/button';
import { getJudgeLimitsHref } from '@/components/entries/management/entryManagementViews';
import { useShowTrials } from '@/hooks/queries/useShowTrials';
import { mapDatabaseToTrial, type DbTrialWithShow } from '@/services/mappers/trialMappers';

const ROW = 'flex min-h-11 flex-wrap items-center justify-between gap-x-4 border-t py-2';

/**
 * The two limits Edit show does not set itself (MYK9-3672): each trial's, which Edit Trial owns,
 * and each judge's per day. A limit is changed in one place only, so these rows just link there.
 */
export const ShowEditLimitLinks: React.FC<{
  showId: string;
  /** Jumps to Trials & dates, where each trial opens its Edit Trial. */
  onOpenTrials?: (() => void) | undefined;
}> = ({ showId, onOpenTrials }) => {
  // Re-read on open, like Trials & dates: a limit just saved in Edit Trial must show here.
  const { data: rows = [] } = useShowTrials(showId, { refetchOnMount: 'always' });
  const trials = rows.map(row => mapDatabaseToTrial(row as unknown as DbTrialWithShow));
  const summary = trials
    .map(trial => {
      const label = formatTrialLabel({ name: trial.name, trialNumber: trial.trialNumber });
      return `${label}: ${trial.maxTotalEntries ?? 'none'}`;
    })
    .join(' · ');

  return (
    <div className="max-w-md text-sm">
      {trials.length > 0 && (
        <div className={ROW}>
          <div className="min-w-0 flex-1">
            <p>Limit per trial</p>
            <p className="text-muted-foreground">{summary}</p>
          </div>
          {onOpenTrials && (
            <Button type="button" variant="link" size="touch" onClick={onOpenTrials}>
              Trials
            </Button>
          )}
        </div>
      )}
      <div className={ROW}>
        <p>Daily limit per judge</p>
        <Button asChild variant="link" size="touch">
          <Link to={getJudgeLimitsHref(showId)} target="_blank" rel="noopener noreferrer">
            Judge limits
          </Link>
        </Button>
      </div>
    </div>
  );
};
