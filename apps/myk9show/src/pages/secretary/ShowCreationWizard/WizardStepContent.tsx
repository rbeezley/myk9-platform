import React from 'react';
import type { ReplicatedReadStatus } from '@/store/trial-store-types';
import type { SyncableClassData } from '@/store/classStore';
import ShowDetailsStep from '@/components/shows/wizard/steps/ShowDetailsStep';
import TrialConfigurationStep from '@/components/shows/wizard/steps/TrialConfigurationStep';
import ClassSelectionStep from '@/components/shows/wizard/steps/ClassSelectionStep';
import LimitsStep from '@/components/shows/wizard/steps/LimitsStep';
import ReviewStep from '@/components/shows/wizard/steps/ReviewStep';
import { PremiumStepCheck } from '@/features/premium-import/PremiumStepCheck';
import type { ShowDetailsPart } from '@/components/shows/wizard/steps/ShowDetailsStep.types';
import {
  getAllowedWizardSteps,
  isWizardStepAllowed,
  WIZARD_STEP,
  type EditMode,
} from './show-creation-wizard-types';
import { getSubmitLabel } from './wizardLabels';
import { getValidationScope } from './showCreationWizardValidation';
import type { WizardTrialView } from '@/utils/wizardTrialNames';

interface WizardStepContentProps {
  currentStep: number;
  editMode: EditMode | undefined;
  /** Resolved launching trial (`resolveFocusTrialId`); null opens the first trial. */
  focusTrialId?: string | null;
  trialView: WizardTrialView;
  existingTrialsReady: boolean;
  existingClasses: SyncableClassData[];
  hasAttemptedNext: boolean;
  isLoading: boolean;
  onCreateShow: () => void;
  onBack: () => void;
  /** True when the show's existing officials could not be read. */
  officialsUnknown?: boolean | undefined;
  /** Read status for the existing-show trial snapshot. */
  existingTrialsReadStatus?: ReplicatedReadStatus | undefined;
  /** Error from the latest existing-show trial snapshot read. */
  existingTrialsReadError?: string | null | undefined;
  /** Retry the existing-show trial snapshot read. */
  onRetryExistingTrials?: (() => void | Promise<void>) | undefined;
  persistedOrganization?: string | undefined;
}

/**
 * Renders the active wizard step. Each step is gated on `currentStep`; the
 * edit-mode-specific props (existing trial counts, DB classes, submit/publish
 * labels) are derived here so the page body stays declarative.
 */
export const WizardStepContent: React.FC<WizardStepContentProps> = ({
  currentStep: requestedStep,
  editMode,
  focusTrialId = null,
  trialView,
  existingTrialsReady,
  existingClasses,
  hasAttemptedNext,
  isLoading,
  onCreateShow,
  onBack,
  officialsUnknown,
  existingTrialsReadStatus,
  existingTrialsReadError,
  onRetryExistingTrials,
  persistedOrganization,
}) => {
  const stepProps = { className: '' };
  // Defensive: a restored draft or stale step index must never render a step the edit mode
  // forbids (add-classes cannot show Trials, so it cannot create or remove one).
  const allowed = getAllowedWizardSteps(editMode);
  const currentStep = isWizardStepAllowed(allowed, requestedStep)
    ? requestedStep
    : (allowed?.[0] ?? requestedStep);
  const details = (part: ShowDetailsPart) => (
    <ShowDetailsStep
      {...stepProps}
      part={part}
      mode={editMode?.mode ?? 'create'}
      persistedOrganization={persistedOrganization}
    />
  );
  switch (currentStep) {
    case WIZARD_STEP.START:
      return details('start');
    case WIZARD_STEP.ENTRIES:
      return (
        <>
          <PremiumStepCheck step="fees" />
          {details('entries')}
        </>
      );
    case WIZARD_STEP.OFFICIALS:
      return (
        <>
          <PremiumStepCheck step="judges" />
          {details('officials')}
        </>
      );
    case WIZARD_STEP.TRIALS: {
      return (
        <TrialConfigurationStep
          {...stepProps}
          trialView={trialView}
          existingTrialsReady={existingTrialsReady}
          existingTrialsReadStatus={existingTrialsReadStatus}
          existingTrialsReadError={existingTrialsReadError}
          onRetryExistingTrials={onRetryExistingTrials}
          submitted={hasAttemptedNext}
        />
      );
    }
    case WIZARD_STEP.CLASSES:
      return (
        <>
          <PremiumStepCheck step="classes" />
          <ClassSelectionStep
            {...stepProps}
            existingDBClasses={
              editMode?.mode === 'add-classes' || editMode?.mode === 'add-trials'
                ? existingClasses.map(c => ({
                    trialId: c.trialId,
                    className: c.className || '',
                    element: c.element || '',
                    level: c.level || '',
                    section: c.section || '',
                  }))
                : undefined
            }
            trialView={trialView}
            {...(focusTrialId ? { focusTrialId } : {})}
            {...(editMode?.mode === 'add-classes' ? { addJudgeToShowId: editMode.showId } : {})}
            feeSetup={!editMode}
          />
        </>
      );
    case WIZARD_STEP.LIMITS:
      return (
        <LimitsStep
          {...stepProps}
          trialView={trialView}
          setsTrialLimits={editMode?.mode !== 'add-classes'}
        />
      );
    case WIZARD_STEP.REVIEW:
      return (
        <ReviewStep
          {...stepProps}
          isLoading={isLoading}
          onCreateShow={onCreateShow}
          onBack={onBack}
          officialsUnknown={officialsUnknown}
          submitLabel={getSubmitLabel(editMode?.mode)}
          trialView={trialView}
          scope={getValidationScope(editMode)}
          existingShowId={editMode?.showId}
        />
      );
    default:
      return details('basics');
  }
};
