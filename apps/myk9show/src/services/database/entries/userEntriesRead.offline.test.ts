/**
 * MYK9-3206: a cold offline My Entries must answer from the device at once. Asking the server first
 * costs the read layer's whole retry wait for the account view, then again for the enrollment
 * enrichment, and the page sits on its loading skeleton for the sum (21+ s measured on production).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDatabaseError } from '@/services/database/databaseError';

const mocks = vi.hoisted(() => ({
  supabaseFrom: vi.fn(),
  entriesGetAll: vi.fn(),
  dogsGetAll: vi.fn(),
  classesGetAll: vi.fn(),
  showsGetAll: vi.fn(),
  trialsGetAll: vi.fn(),
}));

vi.mock('@/services/LoggingService', () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), log: vi.fn() },
}));
vi.mock('../supabaseClient', () => ({
  createDatabaseError,
  logQuery: vi.fn(),
  supabase: { from: mocks.supabaseFrom },
}));
vi.mock('@/services/replication/ReplicatedEntriesTable', () => ({
  replicatedEntriesTable: { getAllOrThrow: mocks.entriesGetAll },
}));
vi.mock('@/services/replication/ReplicatedDogsTable', () => ({
  replicatedDogsTable: { getAllDogs: mocks.dogsGetAll },
}));
vi.mock('@/services/replication/ReplicatedClassesTable', () => ({
  replicatedClassesTable: { getAllOrThrow: mocks.classesGetAll },
}));
vi.mock('@/services/replication/ReplicatedShowsTable', () => ({
  replicatedShowsTable: { getAllShows: mocks.showsGetAll },
}));
vi.mock('@/services/replication/ReplicatedTrialsTable', () => ({
  replicatedTrialsTable: { getAllOrThrow: mocks.trialsGetAll },
}));

import { getUserEntries } from './userEntriesRead';

function setOnline(value: boolean) {
  Object.defineProperty(window.navigator, 'onLine', { value, configurable: true });
}

describe('getUserEntries while the browser reports no network (MYK9-3206)', () => {
  beforeEach(() => {
    mocks.supabaseFrom.mockReset();
    mocks.entriesGetAll.mockResolvedValue([
      {
        id: 'entry-1',
        dogId: 'dog-1',
        classId: 'class-1',
        showId: 'show-1',
        handlerId: 'user-1',
        registrationId: 'reg-1',
      },
    ]);
    mocks.dogsGetAll.mockResolvedValue([{ id: 'dog-1', ownerId: 'user-1' }]);
    mocks.classesGetAll.mockResolvedValue([{ id: 'class-1', trialId: 'trial-1' }]);
    mocks.showsGetAll.mockResolvedValue([{ id: 'show-1' }]);
    mocks.trialsGetAll.mockResolvedValue([{ id: 'trial-1' }]);
    setOnline(false);
  });

  afterEach(() => {
    setOnline(true);
  });

  it('serves the device copy without sending a single request', async () => {
    const result = await getUserEntries('user-1');

    expect(mocks.supabaseFrom).not.toHaveBeenCalled();
    expect(result.source).toBe('replica-offline');
    expect(result.data).toHaveLength(1);
  });
});
