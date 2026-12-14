import { describe, expect, it } from 'vitest';
import type { WizardClassItem } from '../ClassSelectionStep.helpers';
import { describeNames, planTrialCopy } from '../copyTrialClasses';

const cls = (className: string, extra: Record<string, unknown> = {}, judgeId?: string) =>
  ({
    templateId: 'tpl',
    customizations: { className, element: className, level: 'Novice', section: '', ...extra },
    ...(judgeId ? { judgeId } : {}),
  }) as WizardClassItem;

describe('planTrialCopy (MYK9-3044)', () => {
  it('lists the classes the copy adds and removes', () => {
    const plan = planTrialCopy(
      [cls('Interior'), cls('Exterior'), cls('Buried')],
      [cls('Interior'), cls('Detective')],
      new Map()
    );
    expect(plan.added).toEqual(['Exterior', 'Buried']);
    expect(plan.removed).toEqual(['Detective']);
    expect(plan.classes.map(c => c.customizations.className)).toEqual([
      'Interior',
      'Exterior',
      'Buried',
    ]);
  });

  it('copies the judges, including no judge', () => {
    const plan = planTrialCopy(
      [cls('Interior', {}, 'judge-a'), cls('Exterior')],
      [cls('Interior', {}, 'judge-b'), cls('Exterior', {}, 'judge-b')],
      new Map()
    );
    expect(plan.classes.map(c => c.judgeId)).toEqual(['judge-a', undefined]);
  });

  it('never changes a fee: each class keeps the fee its class has in the show', () => {
    const fees = new Map([['Exterior|Novice|', 20]]);
    const plan = planTrialCopy(
      [cls('Exterior', { entryFee: 20 }), cls('Buried')],
      [cls('Buried')],
      fees
    );
    expect(plan.classes.map(c => c.customizations.entryFee)).toEqual([20, undefined]);
  });

  it('keeps the target class it already had rather than the source copy', () => {
    const kept = cls('Interior', { hidesUsed: '3' });
    const plan = planTrialCopy([cls('Interior', { hidesUsed: '1' })], [kept], new Map());
    expect(plan.classes[0]!.customizations.hidesUsed).toBe('3');
  });

  it('describes an empty list as "none"', () => {
    expect(describeNames([])).toBe('none');
    expect(describeNames(['A', 'B'])).toBe('A, B');
  });
});
