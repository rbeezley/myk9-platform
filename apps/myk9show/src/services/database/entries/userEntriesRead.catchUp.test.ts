/**
 * MYK9-3216: a read that names shows the device never attended starts ONE armband catch-up sync and
 * hands it on, so the offline save behind the same read does not run a second refresh.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createDatabaseError } from '@/services/database/databaseError';

const mocks = vi.hoisted(() => ({
  armbandsSync: vi.fn(),
  rememberOpenedShows: vi.fn(),
  rows: [] as Array<Record<string, unknown>>,
}));

vi.mock('@/services/LoggingService', () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), log: vi.fn() },
}));
vi.mock('@/services/replication/attendedShowsFilter', () => ({
  getSyncAccountId: () => 'account-1',
  isExhibitorOnlyAccount: () => true,
  rememberOpenedShows: mocks.rememberOpenedShows,
}));
vi.mock('@/services/replication/ReplicatedArmbandsTable', () => ({
  replicatedArmbandsTable: { sync: mocks.armbandsSync },
}));
vi.mock('../supabaseClient', () => {
  // Every query method returns the same thenable, so any chain resolves to the account rows.
  const chain: Record<string, unknown> = {};
  for (const method of ['select', 'eq', 'order', 'abortSignal', 'or', 'range', 'in', 'limit']) {
    chain[method] = () => chain;
  }
  chain.then = (resolve: (value: unknown) => unknown) =>
    Promise.resolve({ data: mocks.rows, error: null }).then(resolve);
  return {
    createDatabaseError,
    logQuery: vi.fn(),
    supabase: { from: () => chain },
  };
});
vi.mock('@/services/replication/ReplicatedEntriesTable', () => ({
  replicatedEntriesTable: {},
}));
vi.mock('@/services/replication/ReplicatedDogsTable', () => ({ replicatedDogsTable: {} }));
vi.mock('@/services/replication/ReplicatedClassesTable', () => ({ replicatedClassesTable: {} }));
vi.mock('@/services/replication/ReplicatedShowsTable', () => ({ replicatedShowsTable: {} }));
vi.mock('@/services/replication/ReplicatedTrialsTable', () => ({ replicatedTrialsTable: {} }));

import { getUserEntries } from './userEntriesRead';
import { takeArmbandCatchUp } from './armbandCatchUp';

describe('getUserEntries armband catch-up hand-off (MYK9-3216)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    takeArmbandCatchUp('account-1', ['show-new']);
    mocks.rows = [{ id: 'e1', show_id: 'show-new', created_at: '2026-12-01T00:00:00Z' }];
    Object.defineProperty(window.navigator, 'onLine', { value: true, configurable: true });
  });

  it('starts one armband sync for newly named shows and hands its result on', async () => {
    mocks.rememberOpenedShows.mockReturnValue(true);
    mocks.armbandsSync.mockResolvedValue({ success: true });

    await getUserEntries('user-1');

    expect(mocks.armbandsSync).toHaveBeenCalledTimes(1);
    await expect(takeArmbandCatchUp('account-1', ['show-new'])).resolves.toBe(true);
  });

  it('hands on false when the catch-up sync fails, so the save retries', async () => {
    mocks.rememberOpenedShows.mockReturnValue(true);
    mocks.armbandsSync.mockResolvedValue({ success: false });

    await getUserEntries('user-1');

    await expect(takeArmbandCatchUp('account-1', ['show-new'])).resolves.toBe(false);
  });

  it('starts no catch-up when no show is new', async () => {
    mocks.rememberOpenedShows.mockReturnValue(false);

    await getUserEntries('user-1');

    expect(mocks.armbandsSync).not.toHaveBeenCalled();
    expect(takeArmbandCatchUp('account-1', ['show-new'])).toBeNull();
  });
});
