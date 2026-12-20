import { describe, expect, it } from 'vitest';
import { cartTrialLabelsById } from './cartItemTrialLabel';

describe('cartTrialLabelsById (MYK9-3292)', () => {
  it('joins the trial day and the secretary\u2019s label', () => {
    const labels = cartTrialLabelsById([{ id: 'a', name: 'Saturday T1', date: '2027-01-16' }]);
    expect(labels.get('a')).toBe('Sat Jan 16 \u00b7 Saturday T1');
  });

  it('falls back to the day alone, or the name alone', () => {
    const labels = cartTrialLabelsById([
      { id: 'a', name: null, date: '2027-01-17' },
      { id: 'b', name: '  ', date: '2027-01-17' },
      { id: 'c', name: 'Trial 2', date: null },
      { id: 'd', name: null, date: null },
    ]);
    expect(labels.get('a')).toBe('Sun Jan 17');
    expect(labels.get('b')).toBe('Sun Jan 17');
    expect(labels.get('c')).toBe('Trial 2');
    expect(labels.has('d')).toBe(false);
  });

  it('adds the trial number when two same-day trials share a name', () => {
    const labels = cartTrialLabelsById([
      { id: 'a', name: 'Saturday', trial_number: '1', date: '2027-01-16' },
      { id: 'b', name: 'Saturday', trial_number: '2', date: '2027-01-16' },
    ]);
    expect(labels.get('a')).toBe('Sat Jan 16 \u00b7 Saturday (1)');
    expect(labels.get('b')).toBe('Sat Jan 16 \u00b7 Saturday (2)');
  });

  it('suffixes same-day trials whose name and number both collide', () => {
    const labels = cartTrialLabelsById([
      { id: 'a', name: 'Saturday', trial_number: null, date: '2027-01-16' },
      { id: 'b', name: 'Saturday', trial_number: null, date: '2027-01-16' },
      { id: 'c', name: 'Saturday', trial_number: null, date: '2027-01-17' },
    ]);
    expect(labels.get('a')).toBe('Sat Jan 16 \u00b7 Saturday #1');
    expect(labels.get('b')).toBe('Sat Jan 16 \u00b7 Saturday #2');
    expect(labels.get('c')).toBe('Sun Jan 17 \u00b7 Saturday');
  });

  it('accepts a show with no trials', () => {
    expect(cartTrialLabelsById(undefined).size).toBe(0);
  });
});
