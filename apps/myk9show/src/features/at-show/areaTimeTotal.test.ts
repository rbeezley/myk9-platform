/**
 * MYK9-3692: ASCA Advanced and Excellent Interior areas share one max time.
 */
import { describe, expect, it, vi } from 'vitest';

const { getTrialById } = vi.hoisted(() => ({ getTrialById: vi.fn() }));
vi.mock('@/services/replication', () => ({ replicatedTrialsTable: { getTrialById } }));
import { areaCountUpdates, areaTimeTotalSeconds, classAreaTimeTotal } from './areaTimeTotal';
import type { ReplicatedClass } from '@/services/replication/ReplicatedClassesTable';

const cls = (fields: Partial<ReplicatedClass>) => ({ id: 'c', ...fields }) as ReplicatedClass;

describe('area time total', () => {
  it.each([
    ['ASCA', 'Interior', 'Advanced', 300],
    ['ASCA', 'Interior', 'Excellent', 360],
    ['ASCA', 'Interior', 'Open', undefined],
    ['ASCA', 'Exterior', 'Excellent', undefined],
    ['AKC', 'Interior', 'Excellent', undefined],
  ])('%s %s %s shares %s, with no cached rule', async (registry_id, element, level, total) => {
    getTrialById.mockResolvedValue({ registry_id });
    expect(await classAreaTimeTotal(cls({ trialId: 't1', element, level }))).toBe(total);
  });

  it('says so when the registry is not on this device', async () => {
    getTrialById.mockResolvedValue(null);
    const interior = cls({ trialId: 't1', element: 'Interior', level: 'Advanced' });
    expect(await classAreaTimeTotal(interior)).toBe('unknown');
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
