import { describe, expect, it } from 'vitest';
import { cartTrialLabelsById, formatCartTrialLabel } from './cartItemTrialLabel';

describe('formatCartTrialLabel (MYK9-3292)', () => {
  it('joins the trial day and the secretary’s label', () => {
    expect(formatCartTrialLabel({ name: 'Saturday T1', date: '2027-01-16' })).toBe(
      'Sat Jan 16 · Saturday T1'
    );
  });

  it('falls back to the day alone, or the name alone', () => {
    expect(formatCartTrialLabel({ name: null, date: '2027-01-17' })).toBe('Sun Jan 17');
    expect(formatCartTrialLabel({ name: '  ', date: '2027-01-17' })).toBe('Sun Jan 17');
    expect(formatCartTrialLabel({ name: 'Trial 2', date: null })).toBe('Trial 2');
  });

  it('returns null when nothing identifies the trial', () => {
    expect(formatCartTrialLabel({ name: null, date: null })).toBeNull();
  });
});

describe('cartTrialLabelsById', () => {
  it('maps every labelled trial by id and skips unlabelled ones', () => {
    const labels = cartTrialLabelsById([
      { id: 'a', name: 'Saturday T1', date: '2027-01-16' },
      { id: 'b', name: null, date: null },
    ]);
    expect(labels.get('a')).toBe('Sat Jan 16 · Saturday T1');
    expect(labels.has('b')).toBe(false);
  });

  it('accepts a show with no trials', () => {
    expect(cartTrialLabelsById(undefined).size).toBe(0);
  });
});
