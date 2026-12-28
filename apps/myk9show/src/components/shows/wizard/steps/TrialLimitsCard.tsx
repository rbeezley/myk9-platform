import React from 'react';
import { useShallow } from 'zustand/react/shallow';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useWizardStore } from '@/store/wizardStore';
import type { WizardTrialView } from '@/utils/wizardTrialNames';
import { LimitBox } from './LimitBox';

/** "Entry limit per trial" on the Limits step (MYK9-3672): one optional box for each trial. */
export const TrialLimitsCard: React.FC<{ trialView: WizardTrialView }> = ({ trialView }) => {
  const { trials, updateTrial } = useWizardStore(
    useShallow(state => ({ trials: state.trials, updateTrial: state.updateTrial }))
  );
  if (trials.length === 0) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Entry limit per trial</CardTitle>
        <p className="text-sm text-muted-foreground">
          The most entries one trial takes, across all its classes. One dog in one class is one
          entry. Leave a box empty for no limit. The class and judge limits still apply.
        </p>
      </CardHeader>
      <CardContent className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {trials.map(trial => {
          const name = trialView.effectiveNamesByTrialId.get(trial.id) ?? 'Trial';
          return (
            <div key={trial.id} className="flex items-center justify-between gap-3">
              <span className="text-sm">{name}</span>
              <LimitBox
                id={`trial-limit-${trial.id}`}
                ariaLabel={`Entry limit for ${name}`}
                value={trial.entryLimit}
                onCommit={entryLimit => updateTrial(trial.id, { entryLimit })}
              />
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
};
