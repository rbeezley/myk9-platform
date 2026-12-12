import { describe, expect, it } from 'vitest';

import type { ClassChecklistState } from '../classChecklist';
import { PRINT_BUNDLE_ID, type ClassStep } from '../classStepBarModel';
import { classMilestone, classStepGuidance, classStepTag } from '../classStepGuidance';

const IDS = [
  PRINT_BUNDLE_ID,
  'class-started',
  'scoring-complete',
  'results-sheet',
  'result-labels',
  'judge-signature',
];

function steps(states: Partial<Record<string, ClassChecklistState>>): ClassStep[] {
  return IDS.map(id => ({ id, label: id, state: states[id] ?? 'todo' }));
}

describe('classStepGuidance (MYK9-2964)', () => {
  it('describes, scopes and marks every step', () => {
    for (const id of IDS) {
      const guidance = classStepGuidance(id);
      expect(guidance?.description, id).toBeTruthy();
      expect(classStepTag(guidance!), id).toMatch(/^(Required for .+|Optional) · .+/);
    }
  });

  it('marks class start and result labels optional, the rest required', () => {
    const optional = IDS.filter(id => !classStepGuidance(id)?.requiredFor);
    expect(optional).toEqual(['class-started', 'result-labels']);
    expect(classStepTag(classStepGuidance('judge-signature')!)).toBe(
      "Required for closing out · Whole judge's day"
    );
  });
});

describe('classMilestone', () => {
  it('is finished when every required step is done, even with optional ones left', () => {
    const done = steps({
      [PRINT_BUNDLE_ID]: 'done',
      'scoring-complete': 'done',
      'results-sheet': 'done',
      'judge-signature': 'done',
    });
    expect(classMilestone(done)).toBe('finished');
  });

  it('is not finished while the judge has not initialed', () => {
    const open = steps({
      [PRINT_BUNDLE_ID]: 'done',
      'scoring-complete': 'done',
      'results-sheet': 'done',
    });
    expect(classMilestone(open)).toBeNull();
  });

  it('says nothing for a class with no steps', () => {
    expect(classMilestone([])).toBeNull();
  });
});
