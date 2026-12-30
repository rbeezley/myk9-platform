import { describe, expect, it } from 'vitest';
import { checkoutClassLine } from './checkoutClassLine';

describe('checkoutClassLine (MYK9-3798)', () => {
  it('does not repeat a level the class name already states, and names the day', () => {
    expect(
      checkoutClassLine({
        class_name: 'Interior Novice B',
        class_level: 'Novice',
        trial_date: '2027-03-13',
      })
    ).toBe('Interior Novice B · Sat, Mar 13, 2027');
  });

  it('adds a level the name leaves out, and omits an unknown day', () => {
    expect(
      checkoutClassLine({ class_name: 'Detective', class_level: 'Excellent', trial_date: null })
    ).toBe('Detective - Excellent');
  });
});
