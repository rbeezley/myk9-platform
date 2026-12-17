import { describe, expect, it } from 'vitest';

import { laptopClassLifecycles } from './useLaptopClassLifecycles';

const dog = (id: string, classId: string, scored: boolean, extra: object = {}) => ({
  id,
  classId,
  entryStatus: 'confirmed',
  isScored: scored,
  resultStatus: scored ? 'qualified' : 'pending',
  ...extra,
});

describe('laptopClassLifecycles (MYK9-3162)', () => {
  it('calls a placed class complete once every expected dog is accounted for', () => {
    const result = laptopClassLifecycles(['c1'], [dog('a', 'c1', true), dog('b', 'c1', true)]);
    expect(result.get('c1')).toBe('complete');
  });

  it('calls it in progress again once a score is undone', () => {
    const result = laptopClassLifecycles(['c1'], [dog('a', 'c1', true), dog('b', 'c1', false)]);
    expect(result.get('c1')).toBe('in-progress');
  });

  it('does not count an absent or scratched dog against completeness, and reads snake_case rows', () => {
    const result = laptopClassLifecycles(
      ['c1'],
      [
        dog('a', 'c1', true),
        dog('b', 'c1', false, { entryStatus: 'scratched' }),
        { id: 'c', class_id: 'c1', entry_status: 'confirmed', is_scored: true },
      ]
    );
    expect(result.get('c1')).toBe('complete');
  });

  it('says nothing about a class the laptop placed nothing for', () => {
    const result = laptopClassLifecycles(['c1'], [dog('a', 'c2', true)]);
    expect(result.has('c2')).toBe(false);
    expect(result.get('c1')).toBe('in-progress');
  });
});
