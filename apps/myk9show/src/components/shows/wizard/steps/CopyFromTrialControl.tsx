import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useWizardStore } from '@/store/wizardStore';
import { describeNames, previewTrialCopy } from './copyTrialClasses';

interface CopyFromTrialControlProps {
  targetTrialId: string;
  /** Effective trial names, index-aligned with the store's trials. */
  trialNames: readonly string[];
  /** Applies the copy: the step picks the source trial's classes for this trial. */
  onCopy: (sourceTrialId: string) => void;
}

/**
 * "Copy from another trial" (MYK9-3044): pick a trial, see which classes the copy adds and
 * removes, then copy its class list. Judges and fees are per class in this wizard, so each
 * class keeps its own.
 */
export const CopyFromTrialControl: React.FC<CopyFromTrialControlProps> = ({
  targetTrialId,
  trialNames,
  onCopy,
}) => {
  const trials = useWizardStore(state => state.trials);
  const [sourceId, setSourceId] = useState('');

  const sources = trials
    .map((trial, index) => ({ trial, name: trialNames[index] || `Trial ${index + 1}` }))
    .filter(({ trial }) => trial.id !== targetTrialId && trial.classes.length > 0);
  const target = trials.find(trial => trial.id === targetTrialId);
  const targetName =
    trialNames[trials.findIndex(trial => trial.id === targetTrialId)] || 'this trial';
  const source = sources.find(({ trial }) => trial.id === sourceId);

  const plan = source && target ? previewTrialCopy(source.trial.classes, target.classes) : null;

  if (sources.length === 0 || !target) return null;

  const copy = () => {
    if (!plan || !source) return;
    onCopy(source.trial.id);
    setSourceId('');
  };

  return (
    <div className="space-y-3">
      <Select value={sourceId} onValueChange={value => setSourceId(String(value ?? ''))}>
        <SelectTrigger className="min-h-11 w-full sm:w-72" aria-label="Copy from another trial">
          <SelectValue placeholder="Copy from another trial">
            {source ? `Copy from ${source.name}` : undefined}
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          {sources.map(({ trial, name }) => (
            <SelectItem key={trial.id} value={trial.id}>
              {name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      {plan && source && (
        <div className="rounded-lg border-2 border-primary bg-primary/5 p-3" role="group">
          <p className="text-sm font-semibold">
            Copy from {source.name} into {targetName}?
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            Adds: {describeNames(plan.added)}. Removes: {describeNames(plan.removed)}. Each class
            keeps its judge and its fee.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button type="button" size="touch" onClick={copy}>
              Copy
            </Button>
            <Button type="button" variant="outline" size="touch" onClick={() => setSourceId('')}>
              Cancel
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};
