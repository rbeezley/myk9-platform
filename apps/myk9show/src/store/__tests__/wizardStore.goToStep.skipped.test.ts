import { beforeEach, describe, expect, it } from 'vitest';
import { useWizardStore } from '../wizardStore';

describe('wizardStore goToStep with hidden steps', () => {
  beforeEach(() => {
    useWizardStore.getState().resetWizard();
  });

  it('reaches Review past the skipped Limits step in Add trials', () => {
    useWizardStore.setState({
      allowedSteps: [0, 1, 2, 3, 4, 6],
      completedSteps: [0, 1, 2, 3, 4],
      currentStep: 4,
    });
    useWizardStore.getState().goToStep(6);
    expect(useWizardStore.getState().currentStep).toBe(6);
  });

  it('still refuses to jump beyond the next allowed step', () => {
    useWizardStore.setState({
      allowedSteps: [0, 1, 2, 3, 4, 6],
      completedSteps: [0, 1, 2],
      currentStep: 2,
    });
    useWizardStore.getState().goToStep(6);
    expect(useWizardStore.getState().currentStep).toBe(2);
  });

  it('keeps the plain next-step rule when every step is allowed', () => {
    useWizardStore.setState({
      allowedSteps: null,
      completedSteps: [0, 1, 2, 3, 4],
      currentStep: 4,
    });
    useWizardStore.getState().goToStep(6);
    expect(useWizardStore.getState().currentStep).toBe(4);
    useWizardStore.getState().goToStep(5);
    expect(useWizardStore.getState().currentStep).toBe(5);
  });
});
