// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * MYK9-2907: a class this device has never held is applied after the class fetch alone; its
 * judge name, hide count and other lookups land afterwards. The `trials` read starts beside the
 * class fetch. A class already on the device keeps the lookup-first path.
 */
const { mockFrom, mockRpc, resolvers, captured, order, commit } = vi.hoisted(() => ({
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
  commit: { hold: Promise.resolve() as Promise<unknown> },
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
  isRuleCurrent: () => true,
}));
vi.mock('./resolveClassJudgeNames', () => ({
  resolveJudgeNamesForClassRows: resolvers.judges,
}));
vi.mock('@myk9/replication', async importOriginal => ({
  ...(await importOriginal<typeof import('@myk9/replication')>()),
  syncReplicatedTable: vi.fn(async (_table: unknown, adapter: (typeof captured)[number]) => {
    captured.push(adapter);
    await commit.hold;
    return { success: true };
  }),
}));

import { ReplicatedClassesTable } from './ReplicatedClassesTable';
import { invalidateClassEnrichment } from './classEnrichmentCache';

const TRIALS = [{ id: 'trial-1', show_id: 'show-1', registry_id: 'AKC' }];
const ROWS = [
  { id: 'class-1', trial_id: 'trial-1', updated_at: '2026-12-10T00:00:00Z' },
  { id: 'class-2', trial_id: 'trial-1', updated_at: '2026-12-10T00:00:01Z' },
];
const JUDGE = { firstName: 'Jo', lastName: 'Judge' };

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(res => {
    resolve = res;
  });
  return { promise, resolve };
}

/** A keyset-pager chain: the first page holds `rows`, every later page is empty. */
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

function setup(local: Record<string, unknown> = {}) {
  const table = new ReplicatedClassesTable();
  vi.spyOn(table, 'getReplicatedRowsIncludingOtherAccounts').mockImplementation(
    async ids => new Map(ids.filter(id => local[id]).map(id => [id, local[id]])) as never
  );
  const puts: unknown[] = [];
  const stored: Record<string, unknown> = {};
  for (const id of ['class-1', 'class-2']) {
    stored[id] = {
      id,
      isDirty: false,
      data: { id, trialId: 'trial-1' },
      ...(local[`row:${id}`] as object),
    };
  }
  vi.spyOn(
    table as unknown as { runTransaction: (...args: unknown[]) => Promise<unknown> },
    'runTransaction'
  ).mockImplementation(async (_store, _mode, work) =>
    (work as (store: unknown) => Promise<unknown>)({
      get: async (key: string[]) => stored[key[1] as string],
      put: async (row: { id: string }) => {
        puts.push(row);
      },
    })
  );
  return { table, puts };
}

async function fetchRows(table: ReplicatedClassesTable) {
  await table.sync('trial-1');
  return readAdapterRows(table);
}

async function readAdapterRows(_table: ReplicatedClassesTable) {
  const adapter = captured.at(-1)!;
  return adapter.fetchRemoteRows!({ scope: { value: 'trial-1' }, since: 0 }) as Promise<
    Array<Record<string, unknown>>
  >;
}

describe('cold class rows apply before their lookups answer (MYK9-2907)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    captured.length = 0;
    order.length = 0;
    commit.hold = Promise.resolve();
    invalidateClassEnrichment();
    mockFrom.mockImplementation((name: string) => {
      if (name === 'classes') return classesBuilder(ROWS);
      order.push(name);
      return { select: () => ({ in: async () => ({ data: TRIALS, error: null }) }) };
    });
    resolvers.visibility.mockResolvedValue(new Map());
    resolvers.hideCounts.mockResolvedValue(new Map([['class-1', 4]]));
    resolvers.timeLimits.mockResolvedValue(new Map());
    resolvers.judges.mockResolvedValue(
      new Map([
        ['class-1', JUDGE],
        ['class-2', JUDGE],
      ])
    );
  });

  it('returns the rows without waiting for any lookup, then writes the answers onto them', async () => {
    const judges = deferred<Map<string, unknown>>();
    resolvers.judges.mockReturnValue(judges.promise);
    const { table, puts } = setup();

    const rows = await fetchRows(table);

    expect(rows.map(row => row.id)).toEqual(['class-1', 'class-2']);
    expect(rows[0]).toMatchObject({ _judgeResolved: false, num_hides: null });
    expect(puts).toHaveLength(0);

    judges.resolve(
      new Map([
        ['class-1', JUDGE],
        ['class-2', JUDGE],
      ])
    );
    await table.whenEnrichmentSettled();

    expect(puts).toHaveLength(2);
    expect(puts[0]).toMatchObject({
      id: 'class-1',
      data: { judgeFirstName: 'Jo', judgeLastName: 'Judge', judgeResolved: true, hideCount: 4 },
    });
  });

  it('starts the trials read before the class fetch answers', async () => {
    const { table } = setup();

    await fetchRows(table);
    await table.whenEnrichmentSettled();

    expect(order.indexOf('trials')).toBeGreaterThanOrEqual(0);
    expect(order.indexOf('trials')).toBeLessThan(order.indexOf('classes'));
    expect(order.filter(name => name === 'trials')).toHaveLength(1);
  });

  it('leaves a class with an unsent edit alone', async () => {
    const { table, puts } = setup({ 'row:class-1': { isDirty: true } });

    await fetchRows(table);
    await table.whenEnrichmentSettled();

    expect(puts.map(row => (row as { id: string }).id)).toEqual(['class-2']);
  });

  it('keeps the device calm when a lookup fails: rows stay applied and nothing is written', async () => {
    resolvers.judges.mockRejectedValue(new Error('network'));
    resolvers.visibility.mockRejectedValue(new Error('network'));
    resolvers.hideCounts.mockRejectedValue(new Error('network'));
    resolvers.timeLimits.mockRejectedValue(new Error('network'));
    const { table, puts } = setup();

    const rows = await fetchRows(table);
    await table.whenEnrichmentSettled();

    expect(rows).toHaveLength(2);
    expect(puts).toHaveLength(0);
  });

  it('keeps the lookup-first path for a class already on the device', async () => {
    const judges = deferred<Map<string, unknown>>();
    resolvers.judges.mockReturnValue(judges.promise);
    const { table } = setup({ 'class-1': { id: 'class-1' }, 'class-2': { id: 'class-2' } });

    let settled = false;
    const pending = fetchRows(table).then(rows => {
      settled = true;
      return rows;
    });
    await vi.waitFor(() => expect(resolvers.judges).toHaveBeenCalled());
    expect(settled).toBe(false);

    judges.resolve(new Map([['class-1', JUDGE]]));
    const rows = await pending;
    expect(rows.find(row => row.id === 'class-1')).toMatchObject({ _judgeResolved: true });
  });

  it('writes the answers only after the sync has saved the rows', async () => {
    const release = deferred<void>();
    commit.hold = release.promise;
    const { table, puts } = setup();

    const syncing = table.sync('trial-1');
    await vi.waitFor(() => expect(captured).toHaveLength(1));
    await readAdapterRows(table);
    await vi.waitFor(() => expect(resolvers.judges).toHaveBeenCalled());
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(puts).toHaveLength(0);

    release.resolve();
    await syncing;
    await table.whenEnrichmentSettled();
    expect(puts).toHaveLength(2);
  });

  it('leaves a row another tab saved with different lookup inputs alone', async () => {
    const { table, puts } = setup({
      'row:class-1': { data: { id: 'class-1', trialId: 'trial-1', element: 'Buried' } },
    });
    // class-1 was fetched with no element; the saved copy now says Buried.
    await fetchRows(table);
    await table.whenEnrichmentSettled();

    expect(puts.map(row => (row as { id: string }).id)).toEqual(['class-2']);
  });

  it('never saves a judge name beside a different judge id', async () => {
    const { table, puts } = setup({
      'row:class-1': { data: { id: 'class-1', trialId: 'trial-1', judgeId: 'someone-else' } },
    });
    await fetchRows(table);
    await table.whenEnrichmentSettled();

    const saved = puts.find(row => (row as { id: string }).id === 'class-1') as {
      data: Record<string, unknown>;
    };
    expect(saved?.data.judgeFirstName).toBeUndefined();
  });

  it('has the max-time rule on a cold row before the rows are returned', async () => {
    const rule = { fixed: 120, forElement: null, forLevel: null };
    resolvers.timeLimits.mockResolvedValue(new Map([['class-1', rule]]));
    resolvers.judges.mockReturnValue(new Promise(() => undefined));
    const { table } = setup();

    const rows = await fetchRows(table);

    expect(rows[0]).toMatchObject({ _timeLimitRule: rule, _judgeResolved: false });
  });
});
