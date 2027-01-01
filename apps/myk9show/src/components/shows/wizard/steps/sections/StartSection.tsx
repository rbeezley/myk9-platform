/** MYK9-3040: "How do you want to start?", the step before Basics on a new show. */
import React from 'react';
import { Button } from '@/components/ui/button';
import { PremiumStartCard } from '@/features/premium-import/PremiumImportCard';
import { useWizardStore } from '@/store/wizardStore';
import { WIZARD_STEP } from '@/store/wizardSteps';
import { CloneFromShowCombobox } from '../CloneFromShowCombobox';
import { CloneStatusBanner } from '../CloneStatusBanner';
import { SectionHeading } from './SectionHeading';
import { StartOption } from './StartOption';

interface StartSectionProps {
  clubId: string | undefined;
  clubName: string | undefined;
  /** Host-club picker, supplied by the step (which owns club state). */
  clubField: React.ReactNode;
  /** A clone or premium is being read: nothing else may be changed. */
  paused: boolean;
}

export const StartSection: React.FC<StartSectionProps> = ({
  clubId,
  clubName,
  clubField,
  paused,
}) => {
  const started = useWizardStore(state => state.completedSteps.includes(WIZARD_STEP.START));

  const proceed = () => {
    const { markStepCompleted, setCurrentStep } = useWizardStore.getState();
    markStepCompleted(WIZARD_STEP.START);
    setCurrentStep(WIZARD_STEP.BASICS);
  };

  return (
    <div className="space-y-4">
      <SectionHeading>How do you want to start?</SectionHeading>
      <div inert={paused} aria-busy={paused}>
        {clubField}
      </div>
      <CloneFromShowCombobox
        clubId={clubId}
        emptyFallback={
          <StartOption title="Clone from an existing show" disabled>
            {clubName ?? 'This club'} has no earlier show yet. You can clone one next time.
          </StartOption>
        }
      />
      {/* Sibling, not child: the clone's status and recovery never depend on the picker's
          show-list query. */}
      <CloneStatusBanner />
      <PremiumStartCard />
      <div inert={paused}>
        <StartOption
          title={started ? 'Keep going' : 'Start from scratch'}
          action={
            <Button type="button" variant="outline" size="touch" onClick={proceed}>
              {started ? 'Continue with this show' : 'Start with a blank show'}
            </Button>
          }
        >
          {started ? 'Your show stays as it is.' : 'Fill in each step yourself.'}
        </StartOption>
      </div>
    </div>
  );
};
