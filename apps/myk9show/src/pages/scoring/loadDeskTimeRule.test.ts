import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ReplicatedClass } from '@/services/replication/ReplicatedClassesTable';
import { replicatedTrialsTable } from '@/services/replication/ReplicatedTrialsTable';
import { faultLimitFor } from '@myk9/scoring-ui';
import { scoresheetKeyForClass, toClassInfo } from './types';
import { loadDeskTimeRule } from './loadDeskTimeRule';

vi.mock('./types', async importOriginal => ({
  ...(await importOriginal<typeof import('./types')>()),
  scoresheetKeyForClass: vi.fn(),
}));
vi.mock('@/services/replication/ReplicatedTrialsTable', () => ({
  replicatedTrialsTable: { getTrialById: vi.fn() },
}));

const cls = (overrides: Partial<ReplicatedClass> = {}) =>
  ({
    id: 'c1',
    name: 'Interior Novice',
    trialId: 't1',
    timeLimitSeconds: 180,
    areaCount: 1,
    ...overrides,
  }) as ReplicatedClass;

const trialType = (value: string) =>
  vi
    .mocked(replicatedTrialsTable.getTrialById)
    .mockResolvedValue({ id: 't1', trialType: value } as never);

describe('loadDeskTimeRule', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(scoresheetKeyForClass).mockResolvedValue(null);
  });

  // One rule for AKC, UKC and ASCA: the server refuses all three (MYK9-3716).
  it.each(['Scent Work', 'Nosework', 'Scent Detection', 'Scent Work Nationals'])(
    'times a %s class',
    async type => {
      trialType(type);
      expect(await loadDeskTimeRule(cls())).toEqual({
        required: true,
        maxTimeSeconds: 180,
        areaLimitSeconds: [180, 180, 180],
      });
    }
  );

  it('does not require a time in an untimed class', async () => {
    trialType('Obedience');
    expect((await loadDeskTimeRule(cls())).required).toBe(false);
  });

  // The desk form has one total-time field: the most it can be is every area's limit
  // added together (MYK9-3752).
  it('limits a multi-area class to its area limits added together', async () => {
    trialType('Scent Work');
    expect(await loadDeskTimeRule(cls({ areaCount: 3, timeLimitArea2Seconds: 120 }))).toEqual({
      required: true,
      maxTimeSeconds: 480,
      // What a kept area time is held to when a correction becomes Qualified (MYK9-3789).
      areaLimitSeconds: [180, 120, 180],
    });
  });

  it('applies no limit in a multi-area class with no saved max time', async () => {
    trialType('Scent Work');
    expect(await loadDeskTimeRule(cls({ areaCount: 2, timeLimitSeconds: 0 }))).toEqual({
      required: true,
      maxTimeSeconds: undefined,
      areaLimitSeconds: [0, 0, 0],
    });
  });
  // The ringside sheet's limits (MYK9-3719); the server has no fault rule.
  it.each([
    ['UKC_NOSEWORK', 'Novice', { max: 1, registry: 'UKC' }],
    ['ASCA_SCENT_DETECTION', 'Novice', { max: 2, registry: 'ASCA' }],
    ['ASCA_SCENT_DETECTION', 'Advanced', { max: 1, registry: 'ASCA' }],
    ['AKC_SCENT_WORK', 'Novice', undefined],
  ] as const)('reads the fault limit of a %s %s class', async (sheet, level, limit) => {
    trialType('Scent Work');
    vi.mocked(scoresheetKeyForClass).mockResolvedValue(sheet);
    const stored = cls({ name: `Interior ${level}`, level });
    expect((await loadDeskTimeRule(stored)).faultLimit).toEqual(limit);
  });
  // The same level the ringside sheet limits by (classElementLevel).
  it.each([
    ['Interior Advanced', undefined, 1],
    ['Interior 1', 'Advanced', 1],
    ['Interior Advanced', 'Novice', 2],
    ['Interior Novice', '1', 2],
  ])('limits an ASCA "%s" class with stored level %s to %i faults', async (name, level, max) => {
    trialType('Scent Detection');
    vi.mocked(scoresheetKeyForClass).mockResolvedValue('ASCA_SCENT_DETECTION');
    const asca = cls({ name, level } as Partial<ReplicatedClass>);
    expect((await loadDeskTimeRule(asca)).faultLimit).toEqual({ max, registry: 'ASCA' });
    // Ringside's class info carries that level too.
    expect(faultLimitFor('ASCA_SCENT_DETECTION', toClassInfo(asca, 0).level)?.max).toBe(max);
  });
});
