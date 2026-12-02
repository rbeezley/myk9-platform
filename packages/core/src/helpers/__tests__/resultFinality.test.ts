import { describe, expect, it } from 'vitest';
import { isResultFinal } from '../resultFinality';

describe('isResultFinal (MYK9-2709)', () => {
  it.each([
    [null, null, false],
    ['2026-10-24T15:00:00Z', null, false],
    [null, '2026-10-24T18:00:00Z', false],
    ['2026-10-24T15:00:00Z', '2026-10-24T18:00:00Z', true],
    [undefined, undefined, false],
  ])('posted %s, initialled %s -> %s', (posted, initialled, expected) => {
    expect(isResultFinal(posted, initialled)).toBe(expected);
  });
});
