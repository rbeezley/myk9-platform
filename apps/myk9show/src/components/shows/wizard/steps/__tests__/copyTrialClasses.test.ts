import { describe, expect, it } from 'vitest';
import type { WizardClassItem } from '../ClassSelectionStep.helpers';
import { describeNames, previewTrialCopy } from '../copyTrialClasses';

const cls = (className: string): WizardClassItem => ({
  templateId: 'tpl',
  customizations: { className, element: className, level: 'Novice', section: '' },
});

describe('previewTrialCopy (MYK9-3044)', () => {
  it('lists the classes the copy adds and removes', () => {
    expect(
      previewTrialCopy(
        [cls('Interior'), cls('Exterior'), cls('Buried')],
        [cls('Interior'), cls('Detective')]
      )
    ).toEqual({ added: ['Exterior', 'Buried'], removed: ['Detective'] });
  });

  it('adds and removes nothing between trials with the same classes', () => {
    expect(previewTrialCopy([cls('Buried')], [cls('Buried')])).toEqual({
      added: [],
      removed: [],
    });
  });

  it('describes an empty list as "none"', () => {
    expect(describeNames([])).toBe('none');
    expect(describeNames(['A', 'B'])).toBe('A, B');
  });
});
