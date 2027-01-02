/**
 * MYK9-2906: a table is reported synced the moment its own download lands, so a cold device's
 * class list does not wait on armbands or waitlist, while the pass itself stays open.
 */
import { useEffect } from 'react';
import { act, render, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NetworkStatusTestProvider } from '@/test/utils/NetworkStatusTestProvider';
import { useReplicationSync } from '@/hooks/useReplicationSync';
import type { ReplicationSyncContextValue } from '@/context/ReplicationSyncContext';

const mocks = vi.hoisted(() => {
  const makeTable = (name: string) => ({
    name,
    setMutationManager: vi.fn(),
    sync: vi.fn(async () => ({
      tableName: name,
      success: true,
      operation: 'incremental-sync',
      rowsAffected: 0,
      duration: 0,
    })),
    get: vi.fn(),
    getAllLocalIds: vi.fn(),
    clearCache: vi.fn(),
  });
  return {
    makeTable,
    upload: vi.fn(),
    entries: makeTable('entries'),
    armbands: makeTable('armbands'),
  };
});

vi.mock('@/services/database/supabaseClient', async () => ({
  supabase: {
    auth: {
      ...(await import('@/test/mocks/providerAuthSession')).providerAuthSessionStub,
      onAuthStateChange: (cb: (event: string, session: unknown) => void) => {
        cb('INITIAL_SESSION', { user: { id: 'u1' } });
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      },
    },
  },
}));
vi.mock('@/services/replication/sharedMutationManager', () => ({
  mutationManager: {
    uploadPendingMutations: mocks.upload,
    getPendingCount: vi.fn(async () => 0),
    getFailedMutations: vi.fn(async () => []),
  },
}));
vi.mock('@/hooks/useStoreSubscriptions', () => ({ useStoreSubscriptions: vi.fn() }));
vi.mock('./useDiscardRevertCacheSync', () => ({ useDiscardRevertCacheSync: vi.fn() }));
vi.mock('./useRegistrationsReplicaCacheSync', () => ({
  useRegistrationsReplicaCacheSync: vi.fn(),
}));
vi.mock('./useSyncPassScheduler', () => ({ useSyncPassScheduler: vi.fn() }));
vi.mock('@/services/replication/ReplicatedEntriesTable', () => ({
  replicatedEntriesTable: mocks.entries,
}));
vi.mock('@/services/replication/ReplicatedShowsTable', () => ({
  replicatedShowsTable: mocks.makeTable('shows'),
}));
vi.mock('@/services/replication/ReplicatedTrialsTable', () => ({
  replicatedTrialsTable: mocks.makeTable('trials'),
}));
vi.mock('@/services/replication/ReplicatedClassesTable', () => ({
  replicatedClassesTable: mocks.makeTable('classes'),
}));
vi.mock('@/services/replication/ReplicatedDogsTable', () => ({
  replicatedDogsTable: mocks.makeTable('dogs'),
}));
vi.mock('@/services/replication/ReplicatedDogRegistrationsTable', () => ({
  replicatedDogRegistrationsTable: mocks.makeTable('dog_registrations'),
}));
vi.mock('@/services/replication/ReplicatedShowDeskPeopleTable', () => ({
  replicatedShowDeskPeopleTable: mocks.makeTable('people'),
}));
vi.mock('@/services/replication/ReplicatedClubsTable', () => ({
  replicatedClubsTable: mocks.makeTable('clubs'),
}));
vi.mock('@/services/replication/ReplicatedJudgeAssignmentsTable', () => ({
  replicatedJudgeAssignmentsTable: mocks.makeTable('judge_assignments'),
}));
vi.mock('@/services/replication/ReplicatedArmbandsTable', () => ({
  replicatedArmbandsTable: mocks.armbands,
}));
vi.mock('@/services/replication/ReplicatedWaitlistEntriesTable', () => ({
  replicatedWaitlistEntriesTable: mocks.makeTable('waitlist_entries'),
}));
vi.mock('@/services/replication/ReplicatedPaperworkPrintsTable', () => ({
  replicatedPaperworkPrintsTable: mocks.makeTable('paperwork_prints'),
}));

import { ReplicationSyncProvider } from './ReplicationSyncProvider';

const ENTRY_VERSION_KEY = 'myk9:entry-result-replica-version';

function ok(tableName: string) {
  return { tableName, success: true, operation: 'incremental-sync', rowsAffected: 0, duration: 0 };
}

describe('ReplicationSyncProvider per-table sync status (MYK9-2906)', () => {
  let latest: ReplicationSyncContextValue | null;

  function Probe() {
    const value = useReplicationSync();
    useEffect(() => {
      latest = value;
    });
    return null;
  }

  beforeEach(() => {
    latest = null;
    window.localStorage.setItem(ENTRY_VERSION_KEY, '20260620-authenticated-entry-results-view-v2');
    mocks.upload.mockReset().mockResolvedValue([]);
    mocks.entries.sync.mockReset().mockImplementation(async () => ok('entries'));
    mocks.entries.getAllLocalIds.mockReset().mockResolvedValue(new Set(['e1']));
    mocks.entries.clearCache.mockReset().mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('marks entries synced while a slow armbands download is still in flight', async () => {
    let finishArmbands!: () => void;
    mocks.armbands.sync
      .mockReset()
      .mockImplementation(
        () => new Promise(resolve => (finishArmbands = () => resolve(ok('armbands'))))
      );
    const client = new QueryClient();
    render(
      <QueryClientProvider client={client}>
        <NetworkStatusTestProvider value={{ isOnline: true, quality: null }}>
          <ReplicationSyncProvider autoSync={false} syncOnReconnect={false}>
            <Probe />
          </ReplicationSyncProvider>
        </NetworkStatusTestProvider>
      </QueryClientProvider>
    );
    await waitFor(() => expect(latest).not.toBeNull());

    let pass: Promise<void> | undefined;
    act(() => {
      pass = latest!.triggerSync();
    });

    await waitFor(() => expect(latest!.status.tablesStatus.entries).toBe('success'));
    expect(latest!.status.tablesStatus.armbands).toBe('syncing');
    expect(latest!.status.isSyncing).toBe(true);

    await act(async () => {
      finishArmbands();
      await pass;
    });

    expect(latest!.status.tablesStatus.armbands).toBe('success');
    expect(latest!.status.isSyncing).toBe(false);
  });
  it('refreshes a landed table early, and for shows only the ringside boundary key (MYK9-2915)', async () => {
    let finishArmbands!: () => void;
    mocks.armbands.sync
      .mockReset()
      .mockImplementation(
        () => new Promise(resolve => (finishArmbands = () => resolve(ok('armbands'))))
      );
    const client = new QueryClient();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    render(
      <QueryClientProvider client={client}>
        <NetworkStatusTestProvider value={{ isOnline: true, quality: null }}>
          <ReplicationSyncProvider autoSync={false} syncOnReconnect={false}>
            <Probe />
          </ReplicationSyncProvider>
        </NetworkStatusTestProvider>
      </QueryClientProvider>
    );
    await waitFor(() => expect(latest).not.toBeNull());

    let pass: Promise<void> | undefined;
    act(() => {
      pass = latest!.triggerSync();
    });
    await waitFor(() => expect(latest!.status.tablesStatus.shows).toBe('success'));
    await waitFor(() => expect(latest!.status.tablesStatus.entries).toBe('success'));

    const earlyKeys = invalidate.mock.calls.map(([filters]) => filters?.queryKey?.[0]);
    expect(earlyKeys).toContain('entries');
    const showsKeys = invalidate.mock.calls
      .map(([filters]) => filters?.queryKey)
      .filter(key => key?.[0] === 'shows');
    // Only the ringside boundary's own key, never the whole 'shows' prefix.
    expect(showsKeys).toEqual([['shows', 'at-show', 'ringside-boundary']]);

    await act(async () => {
      finishArmbands();
      await pass;
    });
  });

  it('leaves a table the device already holds to the end of the pass (MYK9-3883)', async () => {
    let finishArmbands!: () => void;
    mocks.armbands.sync
      .mockReset()
      .mockImplementation(
        () => new Promise(resolve => (finishArmbands = () => resolve(ok('armbands'))))
      );
    mocks.entries.sync
      .mockReset()
      .mockImplementation(async () => ({ ...ok('entries'), since: 1_000 }));
    const client = new QueryClient();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    render(
      <QueryClientProvider client={client}>
        <NetworkStatusTestProvider value={{ isOnline: true, quality: null }}>
          <ReplicationSyncProvider autoSync={false} syncOnReconnect={false}>
            <Probe />
          </ReplicationSyncProvider>
        </NetworkStatusTestProvider>
      </QueryClientProvider>
    );
    await waitFor(() => expect(latest).not.toBeNull());
    const entriesKeys = () =>
      invalidate.mock.calls.filter(([filters]) => filters?.queryKey?.[0] === 'entries');

    let pass: Promise<void> | undefined;
    act(() => {
      pass = latest!.triggerSync();
    });
    await waitFor(() => expect(latest!.status.tablesStatus.entries).toBe('success'));
    expect(entriesKeys()).toHaveLength(0);

    await act(async () => {
      finishArmbands();
      await pass;
    });
    expect(entriesKeys()).toHaveLength(1);
  });
});
