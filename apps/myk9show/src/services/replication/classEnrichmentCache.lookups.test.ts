// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * MYK9-3244: class bundle lookups in `resolveClassEnrichment`. They answer any subset of the
 * bundle's classes (a partial cache hit), and a trial absent from them is hidden from the caller,
 * so neither case costs a `trials` read.
 */
const { mockFrom, resolvers } = vi.hoisted(() => ({
  mockFrom: vi.fn(),
  resolvers: {
    visibility: vi.fn(),
    hideCounts: vi.fn(),
    timeLimits: vi.fn(),
    judges: vi.fn(),
  },
}));

vi.mock('@/services/database/supabaseClient', () => ({ supabase: { from: mockFrom } }));
vi.mock('@/services/database/persistedAuthUserId', () => ({
  readPersistedAuthUserId: () => 'user-a',
}));
vi.mock('@/utils/logger', () => ({ logger: { warn: vi.fn(), log: vi.fn(), error: vi.fn() } }));
vi.mock('@myk9/core', () => ({ logger: { warn: vi.fn(), log: vi.fn(), error: vi.fn() } }));
vi.mock('./resolveClassVisibility', () => ({
  resolveVisibilityForClassRows: resolvers.visibility,
}));
vi.mock('./resolveClassHideCounts', () => ({
  resolveHideCountsForClassRows: resolvers.hideCounts,
}));
vi.mock('./resolveClassTimeLimitRules', () => ({
  resolveTimeLimitRulesForClassRows: resolvers.timeLimits,
}));
vi.mock('./resolveClassJudgeNames', () => ({ resolveJudgeNamesForClassRows: resolvers.judges }));

import { invalidateClassEnrichment, resolveClassEnrichment } from './classEnrichmentCache';
import type { ClassLookupRows } from './classLookupRows';

const row = (id: string, trialId: string) => ({
  id,
  trial_id: trialId,
  element: 'Interior',
  level: 'Novice',
  section: null,
  time_limit_seconds: 180,
  time_limit_area2_seconds: null,
  time_limit_area3_seconds: null,
});
type Row = ReturnType<typeof row>;

const lookups = {
  show_ids: ['show-1'],
  trials: [{ id: 'trial-1', show_id: 'show-1', registry_id: 'AKC' }],
  show_visibility_settings: [],
  trial_visibility_overrides: [],
  class_visibility_overrides: [],
  sport_class_rules: [],
  judges: [],
  hide_counts: [],
} as unknown as ClassLookupRows;

const deps = {
  shareRead: async <T>(_key: string, read: () => Promise<T>) => read(),
  localTimeLimitRules: async () => new Map(),
  tableName: 'classes',
};
const resolve = (rows: Row[], withLookups?: ClassLookupRows) =>
  resolveClassEnrichment(rows as never, deps as never, withLookups);

beforeEach(() => {
  vi.clearAllMocks();
  invalidateClassEnrichment();
  mockFrom.mockImplementation(() => {
    throw new Error('no table read expected');
  });
  resolvers.visibility.mockImplementation(
    async (rows: Row[]) =>
      new Map(rows.map(r => [r.id, { selfCheckinEnabled: true, visibilityPreset: 'review' }]))
  );
  resolvers.hideCounts.mockImplementation(async (rows: Row[]) => new Map(rows.map(r => [r.id, 3])));
  resolvers.timeLimits.mockImplementation(
    async (rows: Row[]) => new Map(rows.map(r => [r.id, { forElement: null, forLevel: null }]))
  );
  resolvers.judges.mockImplementation(async (rows: Row[]) => new Map(rows.map(r => [r.id, null])));
});

describe('resolveClassEnrichment with bundle lookups (MYK9-3244)', () => {
  it('hands the lookups to the resolvers for the classes that missed on a partial cache hit', async () => {
    await resolve([row('c1', 'trial-1')], lookups);
    vi.clearAllMocks();

    await resolve([row('c1', 'trial-1'), row('c2', 'trial-1')], lookups);

    expect(mockFrom).not.toHaveBeenCalled();
    const [missed, , trials, , passed] = resolvers.hideCounts.mock.calls[0] as unknown[];
    expect((missed as Row[]).map(r => r.id)).toEqual(['c2']);
    expect(trials).toBe(lookups.trials);
    expect(passed).toBe(lookups);
    expect(resolvers.visibility.mock.calls[0]?.[2]).toBe(lookups);
  });

  it('reads no trials for a class whose trial the lookups leave out (hidden from the caller)', async () => {
    const enrichment = await resolve([row('c1', 'trial-1'), row('c9', 'trial-hidden')], lookups);

    expect(mockFrom).not.toHaveBeenCalled();
    expect(enrichment.hideCounts.get('c9')).toBe(3);
  });
});
