import React, { useMemo } from 'react';
import { format, parseISO } from 'date-fns';
import { useShallow } from 'zustand/react/shallow';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useWizardStore } from '@/store/wizardStore';
import { judgeDayLimitPatch } from '@/store/wizardStore.draft';
import { LimitBox } from './LimitBox';
import { collectJudgeDays, DEFAULT_JUDGE_DAY_CAPACITY, judgeDayKey } from './wizardLimits';

const dayLabel = (date: string) => format(parseISO(date), 'EEE MMM d');

/** "Daily entry limit per judge" on the Limits step (MYK9-3043): a row per judge, a box per day. */
export const JudgeDayLimitsCard: React.FC = () => {
  const { trials, judgeDetails, judgeDayLimits } = useWizardStore(
    useShallow(state => ({
      trials: state.trials,
      judgeDetails: state.judgeDetails,
      judgeDayLimits: state.judgeDayLimits,
    }))
  );
  const days = useMemo(() => collectJudgeDays(trials), [trials]);
  const dates = [...new Set(days.map(day => day.date))].sort();
  const judgeIds = [...new Set(days.map(day => day.judgeId))];

  return (
    <Card>
      <CardHeader>
        <CardTitle>Daily entry limit per judge</CardTitle>
        <p className="text-sm text-muted-foreground">
          Total entries across all classes and trials assigned to that judge on that day. Each entry
          counts once: a dog entered in three classes is three entries. A judge day left empty takes
          up to {DEFAULT_JUDGE_DAY_CAPACITY} entries (the show default, which you can change later
          under Waitlist settings).
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        {judgeIds.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No class has a judge yet, so there is no judge day to limit. Assign judges on the
            Classes step, or set a limit later from Show Desk.
          </p>
        ) : (
          judgeIds.map(judgeId => (
            <div key={judgeId} className="space-y-2 rounded-lg border p-3">
              <p className="font-medium">{judgeDetails[judgeId]?.name || 'Judge'}</p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {dates
                  .filter(date => days.some(day => day.judgeId === judgeId && day.date === date))
                  .map(date => (
                    <div key={date} className="flex items-center justify-between gap-3">
                      <span className="text-sm">{dayLabel(date)}</span>
                      <LimitBox
                        id={`judge-day-limit-${judgeId}-${date}`}
                        ariaLabel={`Entry limit for ${judgeDetails[judgeId]?.name || 'judge'} on ${dayLabel(date)}`}
                        value={judgeDayLimits?.[judgeDayKey(judgeId, date)]}
                        placeholder={`${DEFAULT_JUDGE_DAY_CAPACITY} (default)`}
                        blankMeans={`to use the default of ${DEFAULT_JUDGE_DAY_CAPACITY}`}
                        blankLabel="the default"
                        onCommit={limit =>
                          useWizardStore.setState(state =>
                            judgeDayLimitPatch(state.judgeDayLimits, judgeId, date, limit)
                          )
                        }
                      />
                    </div>
                  ))}
              </div>
            </div>
          ))
        )}
      </CardContent>
    </Card>
  );
};
