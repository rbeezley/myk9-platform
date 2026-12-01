import { describe, expect, it } from 'vitest';
import { printableDayOfFee } from '../dayOfFee';

describe('printableDayOfFee (MYK9-2644)', () => {
  it.each([
    [null, null],
    [undefined, null],
    [0, null],
    ['', null],
    ['0', null],
    ['0.00', null],
    ['$0.00', null],
    ['abc', null],
    [-5, null],
  ])('prints no day-of fee for %j', (raw, expected) => {
    expect(printableDayOfFee(raw)).toBe(expected);
  });

  it.each([
    [25, 25],
    ['25', 25],
    ['$27.50', 27.5],
    ['$1,000', 1000],
  ])('prints the day-of fee %j as %j', (raw, expected) => {
    expect(printableDayOfFee(raw)).toBe(expected);
  });
});
