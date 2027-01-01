/** MYK9-3040: Create waits until each thing the premium filled has been confirmed. */
import React from 'react';
import { Button } from '@/components/ui/button';
import { useWizardStore } from '@/store/wizardStore';
import { WIZARD_STEP } from '@/store/wizardSteps';
import type { PremiumStep } from './types';

const STEPS: Record<PremiumStep, { label: string; step: number }> = {
  fees: { label: 'Fees (Entries step)', step: WIZARD_STEP.ENTRIES },
  judges: { label: 'Judges (Officials step)', step: WIZARD_STEP.OFFICIALS },
  classes: { label: 'Classes (Classes step)', step: WIZARD_STEP.CLASSES },
};

export const PremiumReviewPending: React.FC<{ pending: PremiumStep[] }> = ({ pending }) => {
  const setCurrentStep = useWizardStore(state => state.setCurrentStep);
  if (pending.length === 0) return null;
  return (
    <div className="rounded-lg border border-warning/30 bg-warning/10 p-3 space-y-2">
      <p className="text-sm font-medium text-foreground">Still to review from your premium</p>
      <div className="flex flex-wrap gap-2">
        {pending.map(step => (
          <Button
            key={step}
            type="button"
            variant="outline"
            size="touch"
            onClick={() => setCurrentStep(STEPS[step].step)}
          >
            {STEPS[step].label}
          </Button>
        ))}
      </div>
    </div>
  );
};
