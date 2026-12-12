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

const NOT_STARTED = { lifecycle: 'not-started', scoredCount: 0 } as const;

describe('classMilestone', () => {
  it('is ready for show day once the paperwork is printed and the class has not begun', () => {
    expect(classMilestone(steps({ [PRINT_BUNDLE_ID]: 'done' }), NOT_STARTED)).toBe(
      'ready-for-show-day'
    );
  });

  it('says nothing while the paperwork is not done or the class is under way', () => {
    expect(classMilestone(steps({}), NOT_STARTED)).toBeNull();
    const printed = steps({ [PRINT_BUNDLE_ID]: 'done' });
    expect(classMilestone(printed, { lifecycle: 'in-progress', scoredCount: 0 })).toBeNull();
    // A lagging sync: lifecycle still not-started, but dogs are scored, or counts are unknown.
    expect(classMilestone(printed, { lifecycle: 'not-started', scoredCount: 3 })).toBeNull();
    expect(classMilestone(printed, { lifecycle: 'not-started', scoredCount: null })).toBeNull();
    expect(classMilestone(printed, { lifecycle: null, scoredCount: 0 })).toBeNull();
    expect(classMilestone(steps({ [PRINT_BUNDLE_ID]: 'reprint' }), NOT_STARTED)).toBeNull();
  });

  it('is finished when every required step is done, even with optional ones left', () => {
    const done = steps({
      [PRINT_BUNDLE_ID]: 'done',
      'scoring-complete': 'done',
      'results-sheet': 'done',
      'judge-signature': 'done',
    });
    expect(classMilestone(done, { lifecycle: 'complete', scoredCount: 4 })).toBe('finished');
  });

  it('is not finished while the judge has not initialed', () => {
    const open = steps({
      [PRINT_BUNDLE_ID]: 'done',
      'scoring-complete': 'done',
      'results-sheet': 'done',
    });
    expect(classMilestone(open, { lifecycle: 'in-progress', scoredCount: 4 })).toBeNull();
  });

  it('says nothing for a class with no steps', () => {
    expect(classMilestone([], NOT_STARTED)).toBeNull();
  });
});
