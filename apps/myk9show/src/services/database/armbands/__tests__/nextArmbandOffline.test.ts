import { describe, it, expect, vi, beforeEach } from 'vitest';

const state = vi.hoisted(() => ({
  cachedShow: null as { startingArmbandNumber?: number } | null,
  serverFetches: 0,
}));

vi.mock('@/services/replication/ReplicatedShowsTable', () => ({
  replicatedShowsTable: { getShowById: vi.fn(async () => state.cachedShow) },
}));
vi.mock('@/services/replication/ReplicatedArmbandsTable', () => ({
  replicatedArmbandsTable: {
    getByShow: vi.fn(async () => [{ armbandNumber: '203' }, { armbandNumber: '150' }]),
  },
}));
vi.mock('@/services/replication/ReplicatedEntriesTable', () => ({
  replicatedEntriesTable: {},
}));
vi.mock('../../supabaseClient', async () => ({
  supabase: {
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: () => {
            state.serverFetches += 1;
            return Promise.reject(new TypeError('Failed to fetch'));
          },
        }),
      }),
    }),
  },
  logQuery: vi.fn(),
  ...(await vi.importActual<typeof import('../../databaseError')>('../../databaseError')),
}));

import { getNextArmbandForShow } from '../secretary';

describe('getNextArmbandForShow with no internet (MYK9-3137)', () => {
  beforeEach(() => {
    state.cachedShow = null;
    state.serverFetches = 0;
  });

  it('suggests the next number from the device copy of the show and its armbands', async () => {
    state.cachedShow = { startingArmbandNumber: 100 };
    await expect(getNextArmbandForShow('show-1')).resolves.toBe(204);
    expect(state.serverFetches).toBe(0);
  });

  it('never goes below the starting number of the show', async () => {
    state.cachedShow = { startingArmbandNumber: 300 };
    await expect(getNextArmbandForShow('show-1')).resolves.toBe(300);
  });

  it('still fails when the show is not on the device and the server is unreachable', async () => {
    await expect(getNextArmbandForShow('show-1')).rejects.toBeTruthy();
    expect(state.serverFetches).toBe(1);
  });
});
