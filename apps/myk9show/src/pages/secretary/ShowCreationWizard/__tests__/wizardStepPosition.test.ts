import { describe, expect, it } from 'vitest';
import { getAllowedWizardSteps, wizardStepPosition } from '../show-creation-wizard-types';

describe('wizardStepPosition', () => {
  it('counts Start as step 1 for a new show', () => {
    expect(wizardStepPosition(null, -1)).toBe(1);
    expect(wizardStepPosition(null, 0)).toBe(2);
    expect(wizardStepPosition(null, 6)).toBe(8);
  });

  it('counts only the steps Add trials visits, so Review is 6 of 6', () => {
    const allowed = getAllowedWizardSteps({ mode: 'add-trials' } as never);
    expect(allowed).not.toContain(5);
    expect(wizardStepPosition(allowed, 3)).toBe(4);
    expect(wizardStepPosition(allowed, 6)).toBe(allowed!.length);
  });

  it('counts Add classes as 1 of 2 at Classes', () => {
    const allowed = getAllowedWizardSteps({ mode: 'add-classes' } as never);
    expect(wizardStepPosition(allowed, 4)).toBe(1);
  });
});
