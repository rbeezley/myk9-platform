import { describe, expect, it } from 'vitest';

import { formatJudgingTime, judgingSecondsPerDog, totalJudgingSeconds } from './judgingEstimate';

const akc = (element: string, level: string, classSeconds: number | null = null) =>
  judgingSecondsPerDog({ classSeconds, registryId: 'AKC', element, level });

describe('judgingSecondsPerDog (MYK9-3769)', () => {
  it("uses AKC's minutes by level", () => {
    expect([
      akc('Container', 'Novice'),
      akc('Buried', 'Advanced'),
      akc('Exterior', 'Excellent'),
      akc('Interior', 'Excellent'),
      akc('Container', 'Master'),
      akc('Interior', 'Master'),
      akc('Detective', ''),
    ]).toEqual([150, 180, 240, 390, 300, 480, 300]);
  });

  it("prefers the class's own time, in any registry", () => {
    expect(akc('Interior', 'Master', 200)).toBe(200);
    expect(
      judgingSecondsPerDog({
        classSeconds: 90,
        registryId: 'UKC',
        element: 'Vehicle',
        level: 'Novice',
      })
    ).toBe(90);
  });

  it('has no figure for UKC or ASCA without a typed time', () => {
    for (const registryId of ['UKC', 'ASCA']) {
      expect(
        judgingSecondsPerDog({
          classSeconds: null,
          registryId,
          element: 'Interior',
          level: 'Novice',
        })
      ).toBeUndefined();
    }
  });

  it('has no figure for an AKC class that is not Scent Work', () => {
    expect(akc('', '')).toBeUndefined();
    expect(akc('Rally', 'Novice')).toBeUndefined();
  });
});

describe('totals', () => {
  it('formats minutes, and hours from an hour up', () => {
    expect(formatJudgingTime(450)).toBe('7:30');
    expect(formatJudgingTime(11370)).toBe('3:09:30');
  });

  it('adds only when every class with dogs has a figure', () => {
    expect(
      totalJudgingSeconds([
        { count: 2, secondsPerDog: 150 },
        { count: 0, secondsPerDog: undefined },
      ])
    ).toBe(300);
    expect(
      totalJudgingSeconds([
        { count: 2, secondsPerDog: 150 },
        { count: 1, secondsPerDog: undefined },
      ])
    ).toBeUndefined();
    expect(totalJudgingSeconds([{ count: 0, secondsPerDog: undefined }])).toBeUndefined();
  });
});
