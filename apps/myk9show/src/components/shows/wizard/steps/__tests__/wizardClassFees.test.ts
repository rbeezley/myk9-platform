import { describe, expect, it } from 'vitest';
import type { WizardClassItem } from '../ClassSelectionStep.helpers';
import {
  applyFees,
  collectFeeRows,
  countSetAllChanges,
  effectiveClassFee,
  feeMapOf,
  parseClassFeeInput,
  reviewFeeLines,
  withKnownFees,
} from '../wizardClassFees';

const cls = (className: string, entryFee?: number, judgeId?: string): WizardClassItem => ({
  templateId: 'tpl',
  customizations: {
    className,
    element: className,
    level: 'Novice',
    section: '',
    ...(entryFee === undefined ? {} : { entryFee }),
  },
  ...(judgeId ? { judgeId } : {}),
});

describe('parseClassFeeInput (MYK9-3044)', () => {
  it('reads blank as "follows the show fee"', () => {
    expect(parseClassFeeInput('')).toEqual({ kind: 'blank' });
    expect(parseClassFeeInput('   ')).toEqual({ kind: 'blank' });
  });

  it('reads a set amount, with or without $ and cents', () => {
    expect(parseClassFeeInput('20')).toEqual({ kind: 'set', amount: 20 });
    expect(parseClassFeeInput('$22.50')).toEqual({ kind: 'set', amount: 22.5 });
    expect(parseClassFeeInput('.5')).toEqual({ kind: 'set', amount: 0.5 });
  });

  it('refuses $0: a class cannot be free, blank charges the show fee', () => {
    for (const zero of ['0', '0.00', '$0']) {
      expect(parseClassFeeInput(zero)).toEqual({
        kind: 'error',
        message: "A class can't be free. Leave it blank to charge the show fee.",
      });
    }
  });

  it('refuses negative, unreadable and implausibly large amounts', () => {
    expect(parseClassFeeInput('-5')).toEqual({
      kind: 'error',
      message: "A fee can't be negative.",
    });
    expect(parseClassFeeInput('abc').kind).toBe('error');
    expect(parseClassFeeInput('20.123').kind).toBe('error');
    expect(parseClassFeeInput('.').kind).toBe('error');
    expect(parseClassFeeInput('2500').kind).toBe('error');
  });
});

describe('effectiveClassFee', () => {
  it('a set fee wins; blank or 0 charges the show fee, as checkout prices', () => {
    expect(effectiveClassFee(15, 25)).toEqual({ amount: 15, source: 'set here' });
    expect(effectiveClassFee(undefined, 25)).toEqual({ amount: 25, source: 'show fee' });
    expect(effectiveClassFee(0, 25)).toEqual({ amount: 25, source: 'show fee' });
  });
});

describe('fee rows across trials', () => {
  const trials = [
    { id: 't1', classes: [cls('Container', 15), cls('Interior')] },
    { id: 't2', classes: [cls('Interior'), cls('Buried', 30)] },
  ];

  it('lists each class once, in first-seen order, with its fee', () => {
    expect(collectFeeRows(trials).map(r => [r.className, r.fee])).toEqual([
      ['Container', 15],
      ['Interior', undefined],
      ['Buried', 30],
    ]);
  });

  it('writes a fee to every trial that has the class, and only those trials', () => {
    const fees = feeMapOf(trials);
    const interiorKey = collectFeeRows(trials)[1]!.key;
    const changed = applyFees(trials, key => (key === interiorKey ? 20 : fees.get(key)));
    expect(changed.map(t => t.id)).toEqual(['t1', 't2']);
    expect(changed[0]!.classes[1]!.customizations.entryFee).toBe(20);
    expect(changed[1]!.classes[0]!.customizations.entryFee).toBe(20);
    // Untouched classes keep their own object.
    expect(changed[0]!.classes[0]).toBe(trials[0]!.classes[0]);
  });

  it('a blank removes the own fee instead of storing 0', () => {
    const [t1] = applyFees(trials, () => undefined);
    expect(t1!.classes[0]!.customizations).not.toHaveProperty('entryFee');
  });

  it('"Set every class to" previews the count, and Undo restores the earlier fees', () => {
    const rows = collectFeeRows(trials);
    expect(countSetAllChanges(rows, 30)).toBe(2);
    expect(countSetAllChanges(rows, undefined)).toBe(2);

    const before = feeMapOf(trials);
    const afterSet = trials.map(t => {
      const hit = applyFees(trials, () => 30).find(c => c.id === t.id);
      return hit ?? t;
    });
    expect(collectFeeRows(afterSet).map(r => r.fee)).toEqual([30, 30, 30]);

    const undone = afterSet.map(t => {
      const hit = applyFees(afterSet, key => before.get(key)).find(c => c.id === t.id);
      return hit ?? t;
    });
    expect(collectFeeRows(undone).map(r => r.fee)).toEqual([15, undefined, 30]);
  });

  it('a newly picked class takes the fee its class has in another trial', () => {
    const [picked] = withKnownFees([cls('Container')], feeMapOf(trials));
    expect(picked!.customizations.entryFee).toBe(15);
  });

  it('Review groups classes by fee and source', () => {
    expect(reviewFeeLines(collectFeeRows(trials), 25)).toEqual([
      { classNames: ['Container'], amount: 15, source: 'set here' },
      { classNames: ['Interior'], amount: 25, source: 'show fee' },
      { classNames: ['Buried'], amount: 30, source: 'set here' },
    ]);
  });
});
