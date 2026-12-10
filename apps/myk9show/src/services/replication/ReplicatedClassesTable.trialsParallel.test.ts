// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * MYK9-2907: the scope's `trials` read starts beside the class fetch instead of after it, and
 * the lookups reuse that one read.
 */
const { mockFrom, mockRpc, resolvers, captured, order } = vi.hoisted(() => ({
  mockFrom: vi.fn(),
  mockRpc: vi.fn(),
  resolvers: {
    visibility: vi.fn(),
    hideCounts: vi.fn(),
    timeLimits: vi.fn(),
    judges: vi.fn(),
  },
  captured: [] as Array<Record<string, (...args: unknown[]) => Promise<unknown[]>>>,
  order: [] as string[],
}));

vi.mock('@/services/database/supabaseClient', () => ({
  supabase: { from: mockFrom, rpc: mockRpc },
}));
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
vi.mock('@myk9/replication', async importOriginal => ({
  ...(await importOriginal<typeof import('@myk9/replication')>()),
  syncReplicatedTable: vi.fn(async (_table: unknown, adapter: (typeof captured)[number]) => {
    captured.push(adapter);
    return { success: true };
  }),
}));

import { ReplicatedClassesTable } from './ReplicatedClassesTable';
import { invalidateClassEnrichment } from './classEnrichmentCache';

const TRIALS = [{ id: 'trial-1', show_id: 'show-1', registry_id: 'AKC' }];
const ROWS = [{ id: 'class-1', trial_id: 'trial-1', updated_at: '2026-12-10T00:00:00Z' }];

function classesBuilder(rows: unknown[]) {
  let pages = 0;
  const chain: Record<string, unknown> = {};
  for (const step of ['select', 'gt', 'or', 'order', 'eq', 'abortSignal'])
    chain[step] = () => chain;
  chain.range = async () => {
    order.push('classes');
    pages += 1;
    return { data: pages === 1 ? rows : [], error: null };
  };
  return chain;
}

async function fetchRows(since = 0) {
  const table = new ReplicatedClassesTable();
  await table.sync('trial-1');
  return captured.at(-1)!.fetchRemoteRows!({ scope: { value: 'trial-1' }, since });
}

describe('class sync reads trials beside the class fetch (MYK9-2907)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    captured.length = 0;
    order.length = 0;
    invalidateClassEnrichment();
    mockFrom.mockImplementation((name: string) => {
      if (name === 'classes') return classesBuilder(ROWS);
      order.push(name);
      return { select: () => ({ in: async () => ({ data: TRIALS, error: null }) }) };
    });
    resolvers.visibility.mockResolvedValue(new Map());
    resolvers.hideCounts.mockResolvedValue(new Map());
    resolvers.timeLimits.mockResolvedValue(new Map());
    resolvers.judges.mockResolvedValue(new Map());
  });

  it('starts the trials read before the class page answers, and reads trials once', async () => {
    await fetchRows();

    expect(order.indexOf('trials')).toBeGreaterThanOrEqual(0);
    expect(order.indexOf('trials')).toBeLessThan(order.indexOf('classes'));
    expect(order.filter(name => name === 'trials')).toHaveLength(1);
    expect(resolvers.judges).toHaveBeenCalledWith(
      ROWS,
      expect.any(Function),
      TRIALS,
      expect.any(Function)
    );
  });

  it('reads trials again for rows of another trial than the hint', async () => {
    mockFrom.mockImplementation((name: string) => {
      if (name === 'classes') return classesBuilder([{ ...ROWS[0], trial_id: 'trial-2' }]);
      order.push(name);
      return { select: () => ({ in: async () => ({ data: TRIALS, error: null }) }) };
    });

    await fetchRows();

    expect(order.filter(name => name === 'trials')).toHaveLength(2);
  });

  it('does not repeat a failed trials read; the lookups fall back on their own', async () => {
    mockFrom.mockImplementation((name: string) => {
      if (name === 'classes') return classesBuilder(ROWS);
      order.push(name);
      return {
        select: () => ({ in: async () => ({ data: null, error: { message: 'timeout' } }) }),
      };
    });

    await fetchRows();

    expect(order.filter(name => name === 'trials')).toHaveLength(1);
    expect(resolvers.judges).toHaveBeenCalledWith(
      ROWS,
      expect.any(Function),
      undefined,
      expect.any(Function)
    );
  });

  it('sends no trials request for an incremental poll that finds no classes', async () => {
    mockFrom.mockImplementation((name: string) => {
      if (name === 'classes') return classesBuilder([]);
      order.push(name);
      return { select: () => ({ in: async () => ({ data: TRIALS, error: null }) }) };
    });

    await fetchRows(1_700_000_000_000);

    expect(order).not.toContain('trials');
  });
});
