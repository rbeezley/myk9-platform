import React from 'react';
import { Gauge, Edit } from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { WIZARD_STEP } from '@/store/wizardSteps';
import type { WizardState } from '@/store/wizardStore';
import type { WizardTrialView } from '@/utils/wizardTrialNames';
import {
  collectJudgeDays,
  DEFAULT_JUDGE_DAY_CAPACITY,
  judgeDayKey,
  limitClassLabel,
  ownClassLimit,
} from './wizardLimits';

const entryCount = (count: number | null | undefined): string =>
  `${count} ${count === 1 ? 'entry' : 'entries'}`;

interface ReviewLimitsProps {
  trials: WizardState['trials'];
  judgeDetails: WizardState['judgeDetails'];
  judgeDayLimits: WizardState['judgeDayLimits'];
  trialView: WizardTrialView;
  onEdit: (step: number) => void;
}

/**
 * Review's "Limits" card (MYK9-3043): every limit that will be saved, and what stays without
 * one, so an empty box is never mistaken for unlimited room (a judge limit still applies).
 */
export const ReviewLimits: React.FC<ReviewLimitsProps> = ({
  trials,
  judgeDetails,
  judgeDayLimits,
  trialView,
  onEdit,
}) => {
  const judgeDays = collectJudgeDays(trials).filter(
    day => judgeDayLimits?.[judgeDayKey(day.judgeId, day.date)] !== undefined
  );
  const classLines = trials.flatMap(trial =>
    trial.classes
      .map(cls => ({ cls, limit: ownClassLimit(cls.customizations) }))
      .filter(entry => entry.limit !== undefined)
      .map(({ cls, limit }) => ({
        key: `${trial.id}-${limitClassLabel(cls)}`,
        text: `${trialView.effectiveNamesByTrialId.get(trial.id) ?? 'Trial'}: ${limitClassLabel(cls)}`,
        limit: limit!,
      }))
  );
  const trialLines = trials.filter(trial => trial.entryLimit !== undefined);
  const none = judgeDays.length === 0 && classLines.length === 0 && trialLines.length === 0;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Gauge className="h-5 w-5 shrink-0" />
            Entry limits
          </div>
          <Button variant="ghost" size="touch" onClick={() => onEdit(WIZARD_STEP.LIMITS)}>
            <Edit className="h-4 w-4 mr-1" />
            Edit Limits
          </Button>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {none ? (
          <p className="text-muted-foreground">
            No limits set. Every judge day takes up to {DEFAULT_JUDGE_DAY_CAPACITY} entries (the
            show default) and no trial or class has a cap. You can add limits later from Show tools
            (Entry limits), Edit Trial and Edit class.
          </p>
        ) : (
          <>
            {judgeDays.length > 0 && (
              <div>
                <p className="font-medium">Judge daily limits</p>
                <ul className="mt-1 space-y-1">
                  {judgeDays.map(day => (
                    <li key={judgeDayKey(day.judgeId, day.date)}>
                      {judgeDetails[day.judgeId]?.name || 'Judge'},{' '}
                      {format(parseISO(day.date), 'EEE MMM d')}:{' '}
                      {entryCount(judgeDayLimits?.[judgeDayKey(day.judgeId, day.date)])}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {trialLines.length > 0 && (
              <div>
                <p className="font-medium">Trial limits</p>
                <ul className="mt-1 space-y-1">
                  {trialLines.map(trial => (
                    <li key={trial.id}>
                      {trialView.effectiveNamesByTrialId.get(trial.id) ?? 'Trial'}:{' '}
                      {entryCount(trial.entryLimit)}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {classLines.length > 0 && (
              <div>
                <p className="font-medium">Class limits</p>
                <ul className="mt-1 space-y-1">
                  {classLines.map(line => (
                    <li key={line.key}>
                      {line.text}: {entryCount(line.limit)}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <p className="text-muted-foreground">
              Every other trial and class has no limit of its own. A judge day with no limit above
              takes up to {DEFAULT_JUDGE_DAY_CAPACITY} entries, and a judge&apos;s daily limit
              applies to every class that judge has.
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
};
