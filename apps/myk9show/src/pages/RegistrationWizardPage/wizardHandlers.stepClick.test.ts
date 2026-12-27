/** MYK9-3666: the step indicator is not a way around what Next waits for. */
import { describe, expect, it, vi } from 'vitest';
import { createWizardHandlers } from './wizardHandlers';
import type { RegistrationWizardState } from './useRegistrationWizardState';

vi.mock('./submitPaymentStep', () => ({ submitPaymentStep: vi.fn() }));

function clickStep(step: number, canProceed: boolean) {
  const setCurrentStep = vi.fn();
  const state = {
    currentStep: 1,
    // She has been to Payment (2) and come back to Classes (1).
    completedSteps: [0, 1],
    isStepCompleted: (index: number) => index <= 1,
    canProceed: () => canProceed,
    setCurrentStep,
  } as unknown as RegistrationWizardState;
  createWizardHandlers(state).handleStepClick(step);
  return setCurrentStep;
}

describe('handleStepClick', () => {
  it('does not go forward while Next is blocked', () => {
    expect(clickStep(2, false)).not.toHaveBeenCalled();
  });

  it('goes forward once Next would', () => {
    expect(clickStep(2, true)).toHaveBeenCalledWith(2);
  });

  it('always goes back', () => {
    expect(clickStep(0, false)).toHaveBeenCalledWith(0);
  });
});
