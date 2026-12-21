import React from 'react';
import { useWizardStore } from '@/store/wizardStore';
import type { WizardTrialView } from '@/utils/wizardTrialNames';
import { ReviewClassFees } from './ReviewClassFees';
import { ReviewCloneCopy } from './ReviewCloneCopy';
import { ReviewEntryAcceptance } from './ReviewEntryAcceptance';
import { ReviewLimits } from './ReviewLimits';

interface ReviewSetupCardsProps {
  trialView: WizardTrialView;
  onEdit: (step: number) => void;
}

/** Review's cards for what the setup steps chose for a NEW show: class fees, then entry limits. */
export const ReviewSetupCards: React.FC<ReviewSetupCardsProps> = ({ trialView, onEdit }) => {
  const { trials, show, judgeDetails, judgeDayLimits } = useWizardStore();
  return (
    <>
      <ReviewClassFees trials={trials} showFee={show.preEntryFee} onEdit={onEdit} />
      <ReviewLimits
        trials={trials}
        judgeDetails={judgeDetails}
        judgeDayLimits={judgeDayLimits}
        trialView={trialView}
        onEdit={onEdit}
      />
      <ReviewEntryAcceptance onEdit={onEdit} />
      <ReviewCloneCopy />
    </>
  );
};
