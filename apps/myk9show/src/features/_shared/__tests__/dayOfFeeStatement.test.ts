import { describe, expect, it } from 'vitest';
import { dayOfFeeStatement, PRE_ENTRY_ONLY_STATEMENT } from '../dayOfFeeStatement';

describe('dayOfFeeStatement (MYK9-2644)', () => {
  it('is the pre-entry-only line when the show takes no day-of entries, whatever fee is stored', () => {
    expect(dayOfFeeStatement({ acceptsDayOfEntries: false, dayOfShowFee: 35 })).toEqual({
      kind: 'pre-entry-only',
      text: 'Pre-entry only. No day-of-show entries.',
    });
    expect(PRE_ENTRY_ONLY_STATEMENT).toBe('Pre-entry only. No day-of-show entries.');
  });

  it('is the fee when the show takes day-of entries and the fee is above 0', () => {
    expect(dayOfFeeStatement({ acceptsDayOfEntries: true, dayOfShowFee: 35 })).toEqual({
      kind: 'fee',
      amount: 35,
    });
    expect(dayOfFeeStatement({ dayOfShowFee: '$35.50' })).toEqual({ kind: 'fee', amount: 35.5 });
  });

  it('prints nothing for a 0 or blank fee: 0 is no tier, not "$0"', () => {
    expect(dayOfFeeStatement({ acceptsDayOfEntries: true, dayOfShowFee: 0 })).toEqual({
      kind: 'none',
    });
    expect(dayOfFeeStatement({ dayOfShowFee: '0' })).toEqual({ kind: 'none' });
    expect(dayOfFeeStatement({ dayOfShowFee: '' })).toEqual({ kind: 'none' });
    expect(dayOfFeeStatement({ dayOfShowFee: null })).toEqual({ kind: 'none' });
    expect(dayOfFeeStatement({})).toEqual({ kind: 'none' });
  });
});
