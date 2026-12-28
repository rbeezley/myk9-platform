/**
 * MYK9-3692: ASCA Advanced and Excellent Interior areas share one max time.
 */
import { describe, expect, it } from 'vitest';
import { areaCountUpdates, areaTimeTotalSeconds, sharesTimeAcrossAreas } from './areaTimeTotal';
import type { ReplicatedClass } from './ReplicatedClassesTable';

const cls = (fields: Partial<ReplicatedClass>) => ({ id: 'c', ...fields }) as ReplicatedClass;

describe('area time total', () => {
  it('applies to ASCA Advanced and Excellent Interior only', () => {
    expect(sharesTimeAcrossAreas('ASCA', 'Interior', 'Advanced')).toBe(true);
    expect(sharesTimeAcrossAreas('ASCA', 'Interior', 'Excellent')).toBe(true);
    expect(sharesTimeAcrossAreas('ASCA', 'Interior', 'Open')).toBe(false);
    expect(sharesTimeAcrossAreas('ASCA', 'Exterior', 'Excellent')).toBe(false);
    expect(sharesTimeAcrossAreas('AKC', 'Interior', 'Excellent')).toBe(false);
  });

  it('counts area 1 again for an area with no time of its own', () => {
    expect(areaTimeTotalSeconds(cls({ areaCount: 2, timeLimitSeconds: 200 }))).toBe(400);
    expect(areaTimeTotalSeconds(cls({ areaCount: 1, timeLimitSeconds: 200 }))).toBe(200);
  });

  it.each([
    ['Advanced', 300],
    ['Excellent', 360],
  ])('%s: a switch to two areas clears times that would pass the total', (_, total) => {
    const long = areaCountUpdates(cls({ timeLimitSeconds: total }), 2, total);
    expect(long).toHaveProperty('timeLimitSeconds', undefined);
    expect(long).toHaveProperty('time_limit_seconds', undefined);
    expect(long.areaCount).toBe(2);
    expect(areaCountUpdates(cls({ timeLimitSeconds: total / 2 }), 2, total)).toEqual({
      areaCount: 2,
    });
  });

  it('leaves times alone where there is no shared total', () => {
    expect(areaCountUpdates(cls({ timeLimitSeconds: 900 }), 2, undefined)).toEqual({
      areaCount: 2,
    });
  });
});
