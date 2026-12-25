/**
 * The trials, classes and shows tables honour the base contract's
 * `sync(scope, { forceFullSync })` by handing it to the sync engine, which
 * then fetches every row instead of the changes since the watermark. Offline
 * readiness prime depends on it to restore quota-evicted rows (MYK9-752).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { engine } = vi.hoisted(() => ({
  engine: vi.fn(async (..._args: unknown[]) => ({
    tableName: 'x',
    success: true,
    operation: 'incremental-sync' as const,
    rowsAffected: 0,
    duration: 0,
  })),
}));

vi.mock('@myk9/replication', async importOriginal => ({
  ...(await importOriginal<typeof import('@myk9/replication')>()),
  syncReplicatedTable: (...args: unknown[]) => engine(...args),
}));

vi.mock('@/services/database/supabaseClient', () => ({
  supabase: { rpc: vi.fn(), from: vi.fn() },
}));

import { ReplicatedTrialsTable } from './ReplicatedTrialsTable';
import { ReplicatedClassesTable } from './ReplicatedClassesTable';
import { ReplicatedShowsTable } from './ReplicatedShowsTable';
import { ReplicatedWaitlistEntriesTable } from './ReplicatedWaitlistEntriesTable';
import { classColumnsBackfill } from './classReplicaColumnBackfill';

const tables = [
  ['trials', () => new ReplicatedTrialsTable()],
  ['classes', () => new ReplicatedClassesTable()],
  ['shows', () => new ReplicatedShowsTable()],
] as const;

describe.each(tables)('%s table sync forceFullSync', (_name, make) => {
  beforeEach(() => {
    engine.mockClear();
    // Columns already backfilled: the default stays incremental (MYK9-3294 has its own test).
    vi.spyOn(classColumnsBackfill, 'owed').mockReturnValue(false);
  });

  it('passes forceFullSync: true to the engine when asked', async () => {
    await make().sync('scope-1', { forceFullSync: true });
    expect(engine).toHaveBeenCalledTimes(1);
    expect(engine.mock.calls[0]?.[2]).toEqual({ value: 'scope-1' });
    expect(engine.mock.calls[0]?.[3]).toMatchObject({ forceFullSync: true });
  });

  it('stays incremental by default', async () => {
    await make().sync('scope-1');
    expect(engine.mock.calls[0]?.[3]).toMatchObject({ forceFullSync: false });
  });
});

// MYK9-3558: undoing a draw hard-deletes waitlist rows; only a full sync removes them.
describe('waitlist table sync forceFullSync', () => {
  beforeEach(() => {
    engine.mockClear();
  });

  it('passes forceFullSync: true to the engine when asked', async () => {
    await new ReplicatedWaitlistEntriesTable().sync('', { forceFullSync: true });
    expect(engine.mock.calls[0]?.[3]).toMatchObject({ forceFullSync: true });
  });

  it('stays incremental by default', async () => {
    await new ReplicatedWaitlistEntriesTable().sync();
    expect(engine).toHaveBeenCalledTimes(1);
    expect(engine.mock.calls[0]?.[3]).not.toMatchObject({ forceFullSync: true });
  });
});

describe('classes: one full sync per scope after a new class column (MYK9-3294)', () => {
  beforeEach(() => {
    engine.mockClear();
  });

  it('forces a full sync while the scope owes it, and settles it only on success', async () => {
    vi.spyOn(classColumnsBackfill, 'owed').mockReturnValue(true);
    const settle = vi.spyOn(classColumnsBackfill, 'settle').mockImplementation(() => {});

    engine.mockResolvedValueOnce({
      tableName: 'classes',
      success: false,
      operation: 'full-sync' as never,
      rowsAffected: 0,
      duration: 0,
    });
    await new ReplicatedClassesTable().sync('trial-9');
    expect(engine.mock.calls[0]?.[3]).toMatchObject({ forceFullSync: true });
    expect(settle).not.toHaveBeenCalled();

    await new ReplicatedClassesTable().sync('trial-9');
    expect(engine.mock.calls[1]?.[3]).toMatchObject({ forceFullSync: true });
    expect(settle).toHaveBeenCalledWith('trial-9');
  });
});
