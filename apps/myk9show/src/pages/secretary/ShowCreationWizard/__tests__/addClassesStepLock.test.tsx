import { WIZARD_STEP } from '@/store/wizardSteps';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import { WizardStepContent } from '../WizardStepContent';
import { assertAddClassesCreatesNoTrials } from '../classConfigurationValidation';
import {
  getAllowedWizardSteps,
  getPreviousAllowedStep,
  isWizardStepAllowed,
} from '../show-creation-wizard-types';

vi.mock('@/components/shows/wizard/steps/ShowDetailsStep', () => ({
  default: () => <div data-testid="step-details" />,
}));
vi.mock('@/components/shows/wizard/steps/TrialConfigurationStep', () => ({
  default: () => <div data-testid="step-trials">Add Trial</div>,
}));
vi.mock('@/components/shows/wizard/steps/ClassSelectionStep', () => ({
  default: () => <div data-testid="step-classes" />,
}));
vi.mock('@/components/shows/wizard/steps/ReviewStep', () => ({
  default: () => <div data-testid="step-review" />,
}));

const baseProps = {
  trialView: { effectiveNamesByTrialId: new Map(), persistedTrialCount: 0, hasAnyTrials: true },
  existingTrialsReady: true,
  existingClasses: [],
  hasAttemptedNext: false,
  isLoading: false,
  onCreateShow: vi.fn(),
  onBack: vi.fn(),
};

describe('add-classes step lock', () => {
  it('allows Classes and Review only; other modes allow everything', () => {
    expect(getAllowedWizardSteps({ showId: 's', mode: 'add-classes' })).toEqual([
      WIZARD_STEP.CLASSES,
      WIZARD_STEP.REVIEW,
    ]);
    // Limits is for a new show only (MYK9-3043): Add trials skips it.
    expect(getAllowedWizardSteps({ showId: 's', mode: 'add-trials' })).toEqual([
      WIZARD_STEP.BASICS,
      WIZARD_STEP.ENTRIES,
      WIZARD_STEP.OFFICIALS,
      WIZARD_STEP.TRIALS,
      WIZARD_STEP.CLASSES,
      WIZARD_STEP.REVIEW,
    ]);
    expect(getAllowedWizardSteps(undefined)).toBeNull();
    expect(isWizardStepAllowed([WIZARD_STEP.CLASSES, WIZARD_STEP.REVIEW], WIZARD_STEP.TRIALS)).toBe(
      false
    );
    expect(isWizardStepAllowed(null, WIZARD_STEP.TRIALS)).toBe(true);
  });

  it('Back has no destination before Classes in add-classes, and steps back normally elsewhere', () => {
    expect(
      getPreviousAllowedStep([WIZARD_STEP.CLASSES, WIZARD_STEP.REVIEW], WIZARD_STEP.CLASSES)
    ).toBeNull();
    expect(
      getPreviousAllowedStep([WIZARD_STEP.CLASSES, WIZARD_STEP.REVIEW], WIZARD_STEP.REVIEW)
    ).toBe(WIZARD_STEP.CLASSES);
    expect(getPreviousAllowedStep(null, WIZARD_STEP.CLASSES)).toBe(WIZARD_STEP.TRIALS);
  });

  it('never renders the Trials step (no Add trial control) even if asked for the Trials step', () => {
    render(
      <WizardStepContent
        {...baseProps}
        currentStep={WIZARD_STEP.TRIALS}
        editMode={{ showId: 's', mode: 'add-classes' }}
      />
    );
    expect(screen.queryByTestId('step-trials')).not.toBeInTheDocument();
    expect(screen.queryByText('Add Trial')).not.toBeInTheDocument();
    expect(screen.getByTestId('step-classes')).toBeInTheDocument();
  });

  it('still renders Trials in add-trials and create modes (control)', () => {
    const { unmount } = render(
      <WizardStepContent
        {...baseProps}
        currentStep={WIZARD_STEP.TRIALS}
        editMode={{ showId: 's', mode: 'add-trials' }}
      />
    );
    expect(screen.getByTestId('step-trials')).toBeInTheDocument();
    unmount();
    render(
      <WizardStepContent {...baseProps} currentStep={WIZARD_STEP.TRIALS} editMode={undefined} />
    );
    expect(screen.getByTestId('step-trials')).toBeInTheDocument();
  });

  it('save refuses a wizard trial that is not a stored trial of the show', () => {
    const editMode = { mode: 'add-classes' };
    expect(() => assertAddClassesCreatesNoTrials(editMode, [{ id: 'a' }], ['a'])).not.toThrow();
    expect(() =>
      assertAddClassesCreatesNoTrials(editMode, [{ id: 'a' }, { id: 'new' }], ['a'])
    ).toThrow(/cannot create trials/);
    expect(() =>
      assertAddClassesCreatesNoTrials({ mode: 'add-trials' }, [{ id: 'new' }], [])
    ).not.toThrow();
  });
});
