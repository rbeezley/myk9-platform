import { afterEach, describe, expect, it } from 'vitest';
import { classFeeIssues } from '../classFeeIssues';
import { useClassFeeDraftStore } from '../classFeeDraftStore';
import { collectFeeRows } from '../wizardClassFees';

const cls = (className: string, entryFee?: number) => ({
  templateId: 'tpl',
  customizations: {
    className,
    element: className,
    level: '',
    section: '',
    ...(entryFee === undefined ? {} : { entryFee }),
  },
});

const trials = [{ id: 't1', classes: [cls('Container', 10), cls('Interior', 20)] }];

afterEach(() => {
  useClassFeeDraftStore.getState().clear();
});

describe('classFeeIssues (MYK9-3044)', () => {
  it('blocks Next on a class fee below the junior handler fee', () => {
    expect(classFeeIssues(trials, 15)).toEqual([
      {
        field: 'class-fee-0',
        message: "Container: A class fee can't be less than the junior handler fee ($15.00).",
      },
    ]);
    expect(classFeeIssues(trials, undefined)).toEqual([]);
  });

  it('blocks Next while a box still holds an amount that is not a fee', () => {
    const key = collectFeeRows(trials)[1]!.key;
    useClassFeeDraftStore.getState().setInvalid(key, 'Enter an amount like 20 or 20.00.');
    expect(classFeeIssues(trials, undefined)).toEqual([
      { field: 'class-fee-1', message: 'Interior: Enter an amount like 20 or 20.00.' },
    ]);
    useClassFeeDraftStore.getState().setInvalid(key, null);
    expect(classFeeIssues(trials, undefined)).toEqual([]);
  });
});
