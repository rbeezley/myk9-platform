import React, { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useWizardStore } from '@/store/wizardStore';
import type { WizardTrialView } from '@/utils/wizardTrialNames';
import { ClassLimitsGrid } from './ClassLimitsGrid';
import { EntryAcceptanceCard } from './EntryAcceptanceCard';
import { JudgeDayLimitsCard } from './JudgeDayLimitsCard';
import {
  applyLimits,
  countAllLimits,
  DEFAULT_JUDGE_DAY_CAPACITY,
  liveJudgeDayLimits,
} from './wizardLimits';

interface LimitsStepProps {
  className?: string;
  trialView: WizardTrialView;
}

/**
 * The optional Limits step (MYK9-3043): a judge's daily entry limit and a class's entry limit,
 * both of which Show Desk and Edit class already edit after the show exists. Nothing here
 * blocks Next; an empty step keeps today's behavior.
 */
const LimitsStep: React.FC<LimitsStepProps> = ({ className, trialView }) => {
  const { trials, judgeDayLimits, updateTrial, isNewShow } = useWizardStore(
    useShallow(state => ({
      // Add trials / Add classes edit a show that exists; how it accepts entries is not theirs.
      isNewShow: state.editBaselineJudgeIds === null,
      trials: state.trials,
      judgeDayLimits: state.judgeDayLimits,
      updateTrial: state.updateTrial,
    }))
  );
  // Bumped by Clear all and its Undo so the class grid drops its own Undo (one undo at a time).
  const [gridKey, setGridKey] = useState(0);
  const [cleared, setCleared] = useState<null | {
    classes: Array<{ id: string; classes: (typeof trials)[number]['classes'] }>;
    judgeDay: Record<string, number>;
  }>(null);

  const classCounts = countAllLimits(trials);
  const judgeDay = liveJudgeDayLimits(judgeDayLimits ?? {}, trials);
  const judgeCount = Object.keys(judgeDay).length;
  const anySet = classCounts.set > 0 || judgeCount > 0;

  const clearAll = () => {
    const classes = applyLimits(trials, () => undefined);
    setCleared({
      classes: classes.map(({ id }) => ({
        id,
        classes: trials.find(trial => trial.id === id)?.classes ?? [],
      })),
      judgeDay: { ...judgeDayLimits },
    });
    for (const { id, classes: next } of classes) updateTrial(id, { classes: next });
    useWizardStore.setState({ judgeDayLimits: {}, isDirty: true });
    setGridKey(key => key + 1);
  };

  const undoClear = () => {
    if (!cleared) return;
    for (const { id, classes } of cleared.classes) updateTrial(id, { classes });
    useWizardStore.setState({ judgeDayLimits: cleared.judgeDay, isDirty: true });
    setGridKey(key => key + 1);
    setCleared(null);
  };

  return (
    <div className={`space-y-6 ${className ?? ''}`} data-testid="limits-step">
      <Card>
        <CardContent className="pt-6 text-sm text-muted-foreground">
          <p>
            <strong className="text-foreground">Optional.</strong> A class box left empty has no
            class limit; a judge day left empty takes up to {DEFAULT_JUDGE_DAY_CAPACITY} entries.
            You can change any of this later: a judge&apos;s limit in Show tools (Daily limits per
            judge), a class&apos;s limit in Edit class. If you leave every box empty, nothing
            changes.
          </p>
        </CardContent>
      </Card>
      {isNewShow && <EntryAcceptanceCard />}
      <JudgeDayLimitsCard />
      <ClassLimitsGrid key={gridKey} trialView={trialView} />
      <div className="flex flex-wrap items-center gap-3 text-sm" role="status">
        <span>
          {anySet
            ? `${judgeCount} judge ${judgeCount === 1 ? 'limit' : 'limits'} and ${classCounts.set} class ${classCounts.set === 1 ? 'limit' : 'limits'} set.`
            : 'No limits set. You can add them later.'}
        </span>
        {anySet && (
          <Button type="button" variant="link" size="touch" onClick={clearAll}>
            Clear all limits
          </Button>
        )}
        {cleared && !anySet && (
          <Button type="button" variant="ghost" size="touch" onClick={undoClear}>
            Undo
          </Button>
        )}
      </div>
    </div>
  );
};

export default LimitsStep;
