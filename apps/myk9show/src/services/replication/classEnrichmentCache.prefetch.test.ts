// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * MYK9-2907: a cold trial-scoped class sync starts its `trials` read beside the class fetch.
 * The prefetch must save the round trip without adding requests: none on a warm device, none
 * again for a trial with no classes, and none that outlives a cancelled sync.
 */
const { mockFrom, resolvers, abortSpy } = vi.hoisted(() => ({
  mockFrom: vi.fn(),
  resolvers: {
    visibility: vi.fn(),
    hideCounts: vi.fn(),
    timeLimits: vi.fn(),
    judges: vi.fn(),
  },
  abortSpy: vi.fn(),
}));

vi.mock('@/services/database/supabaseClient', () => ({ supabase: { from: mockFrom } }));
vi.mock('@/services/database/persistedAuthUserId', () => ({
  readPersistedAuthUserId: () => 'user-a',
}));
vi.mock('@/utils/logger', () => ({ logger: { warn: vi.fn(), log: vi.fn(), error: vi.fn() } }));
vi.mock('./resolveClassVisibility', () => ({
  resolveVisibilityForClassRows: resolvers.visibility,
}));
vi.mock('./resolveClassHideCounts', () => ({
  resolveHideCountsForClassRows: resolvers.hideCounts,
}));
vi.mock('./resolveClassTimeLimitRules', () => ({
  resolveTimeLimitRulesForClassRows: resolvers.timeLimits,
}));
vi.mock('./resolveClassJudgeNames', () => ({
  resolveJudgeNamesForClassRows: resolvers.judges,
}));

import {
  clearClassTrialPrefetch,
  invalidateClassEnrichment,
  noteTrialHadNoClasses,
  prefetchClassTrials,
  resolveClassEnrichment,
} from './classEnrichmentCache';

const TRIAL = { id: 'trial-1', show_id: 'show-1', registry_id: 'AKC' };
const ROWS = [{ id: 'class-1', trial_id: 'trial-1' }] as never[];
const deps = {
  shareRead: ((_key: string, read: () => Promise<unknown>) => read()) as never,
  localTimeLimitRules: async () => new Map(),
  tableName: 'classes',
};
const trialsCalls = () => mockFrom.mock.calls.filter(call => call[0] === 'trials');

describe('class trials prefetch (MYK9-2907)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    invalidateClassEnrichment();
    clearClassTrialPrefetch();
    mockFrom.mockImplementation(() => {
      const query = {
        select: () => query,
        in: () => query,
        abortSignal: (signal: AbortSignal) => {
          abortSpy(signal);
          return query;
        },
        then: (resolve: (value: unknown) => void) => resolve({ data: [TRIAL], error: null }),
      };
      return query;
    });
    resolvers.visibility.mockResolvedValue(new Map());
    resolvers.hideCounts.mockResolvedValue(new Map());
    resolvers.timeLimits.mockResolvedValue(new Map());
    resolvers.judges.mockResolvedValue(new Map());
  });

  it('reads trials once: the prefetch is what enrichment uses', async () => {
    prefetchClassTrials('trial-1');
    expect(trialsCalls()).toHaveLength(1);

    await resolveClassEnrichment(ROWS, deps);

    expect(trialsCalls()).toHaveLength(1);
    expect(resolvers.visibility).toHaveBeenCalledWith(ROWS, [TRIAL], undefined);
  });

  it('hands the sync signal to the read so a cancelled sync releases it', () => {
    const controller = new AbortController();
    prefetchClassTrials('trial-1', controller.signal);
    expect(abortSpy).toHaveBeenCalledWith(controller.signal);
  });

  it('starts no read for a sync that is already cancelled', () => {
    const controller = new AbortController();
    controller.abort();
    prefetchClassTrials('trial-1', controller.signal);
    expect(trialsCalls()).toHaveLength(0);
  });

  it('adds no request for a trial that just returned no classes', async () => {
    prefetchClassTrials('trial-1');
    expect(trialsCalls()).toHaveLength(1);
    noteTrialHadNoClasses('trial-1');
    // A forced pass invalidates before it prefetches, as every poll of an empty trial does.
    for (let poll = 0; poll < 3; poll += 1) {
      invalidateClassEnrichment();
      prefetchClassTrials('trial-1');
    }
    expect(trialsCalls()).toHaveLength(1);
  });

  it('keeps one trial prefetch when a sibling trial pass invalidates meanwhile', async () => {
    prefetchClassTrials('trial-1');
    invalidateClassEnrichment();
    prefetchClassTrials('trial-2');
    await resolveClassEnrichment(ROWS, deps);
    expect(trialsCalls()).toHaveLength(2);
    expect(resolvers.visibility).toHaveBeenCalledWith(ROWS, [TRIAL], undefined);
  });

  it('adds no request once the show of the trial is known', async () => {
    await resolveClassEnrichment(ROWS, deps);
    const before = trialsCalls().length;
    prefetchClassTrials('trial-1');
    expect(trialsCalls()).toHaveLength(before);
  });

  it('falls back to its own read when the prefetch failed', async () => {
    mockFrom.mockImplementationOnce(() => {
      throw new Error('network down');
    });
    prefetchClassTrials('trial-1');
    await resolveClassEnrichment(ROWS, deps);
    expect(trialsCalls()).toHaveLength(2);
    expect(resolvers.visibility).toHaveBeenCalledWith(ROWS, [TRIAL], undefined);
  });

  it('lets a retry prefetch again after a failed read', async () => {
    mockFrom.mockImplementationOnce(() => {
      throw new Error('network down');
    });
    prefetchClassTrials('trial-1');
    expect(trialsCalls()).toHaveLength(1);
    await new Promise(resolve => setTimeout(resolve, 0));
    prefetchClassTrials('trial-1');
    expect(trialsCalls()).toHaveLength(2);
  });
});
