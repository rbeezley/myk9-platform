/** MYK9-3666: the step indicator is not a way around what Next waits for. */
import { describe, expect, it, vi } from 'vitest';
import { createWizardHandlers } from './wizardHandlers';
import type { RegistrationWizardState } from './useRegistrationWizardState';

vi.mock('./submitPaymentStep', () => ({ submitPaymentStep: vi.fn() }));

const DOGS = 0;
const CLASSES = 1;
const PAYMENT = 2;

/** She has been to Payment and come back, so every step up to it is clickable. */
function click(step: number, over: Partial<RegistrationWizardState> = {}) {
  const setCurrentStep = vi.fn();
  const state = {
    currentStep: CLASSES,
    currentWorkflowConfig: { steps: ['dog-selection', 'class-selection', 'payment'] },
    completedSteps: [DOGS, CLASSES],
    isStepCompleted: (index: number) => index <= CLASSES,
    canProceed: () => true,
    fullChoiceUnanswered: false,
    setCurrentStep,
    ...over,
  } as unknown as RegistrationWizardState;
  createWizardHandlers(state).handleStepClick(step);
  return setCurrentStep;
}

describe('handleStepClick', () => {
  it('does not go forward while Next is blocked', () => {
    expect(click(PAYMENT, { canProceed: () => false })).not.toHaveBeenCalled();
  });

  it('goes forward once Next would', () => {
    expect(click(PAYMENT)).toHaveBeenCalledWith(PAYMENT);
    expect(click(PAYMENT, { currentStep: DOGS })).toHaveBeenCalledWith(PAYMENT);
  });

  it('from Dogs, stops at Classes while a full class still needs an answer', () => {
    const unanswered = { currentStep: DOGS, fullChoiceUnanswered: true };
    expect(click(PAYMENT, unanswered)).toHaveBeenCalledWith(CLASSES);
  });

  it('always goes back', () => {
    const blocked = { canProceed: () => false, fullChoiceUnanswered: true };
    expect(click(DOGS, blocked)).toHaveBeenCalledWith(DOGS);
  });
});
