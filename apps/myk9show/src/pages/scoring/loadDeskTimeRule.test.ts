import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ReplicatedClass } from '@/services/replication/ReplicatedClassesTable';
import { replicatedTrialsTable } from '@/services/replication/ReplicatedTrialsTable';
import { scoresheetKeyForClass } from './types';
import { loadDeskTimeRule } from './loadDeskTimeRule';

vi.mock('./types', () => ({ scoresheetKeyForClass: vi.fn() }));
vi.mock('@/services/replication/ReplicatedTrialsTable', () => ({
  replicatedTrialsTable: { getTrialById: vi.fn() },
}));

const cls = (overrides: Partial<ReplicatedClass> = {}) =>
  ({
    id: 'c1',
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
      expect(await loadDeskTimeRule(cls())).toEqual({ required: true, maxTimeSeconds: 180 });
    }
  );

  it('does not require a time in an untimed class', async () => {
    trialType('Obedience');
    expect((await loadDeskTimeRule(cls())).required).toBe(false);
  });

  it('compares the one time field against no limit in a multi-area class', async () => {
    trialType('Scent Work');
    expect(await loadDeskTimeRule(cls({ areaCount: 2 }))).toEqual({
      required: true,
      maxTimeSeconds: undefined,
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
    expect((await loadDeskTimeRule(cls({ level }))).faultLimit).toEqual(limit);
  });
});
