/**
 * MYK9-3207: the provider says whether the device has finished a clean FULL pass, so a caller that
 * only needs its writes sent can skip a broad one. A scoped pass never changes it, a failed table
 * clears it, and signing out forgets it.
 */
import { useEffect } from 'react';
import { act, waitFor } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NetworkStatusTestProvider } from '@/test/utils/NetworkStatusTestProvider';
import { useReplicationSync } from '@/hooks/useReplicationSync';
import type { ReplicationSyncContextValue } from '@/context/ReplicationSyncContext';

const mocks = vi.hoisted(() => {
  const failing = new Set<string>();
  const makeTable = (name: string) => ({
    name,
    setMutationManager: vi.fn(),
    sync: vi.fn(async () => {
      if (failing.has(name)) {
        return {
          tableName: name,
          success: false,
          operation: 'incremental-sync',
          rowsAffected: 0,
          duration: 0,
          error: 'boom',
        };
      }
      return {
        tableName: name,
        success: true,
        operation: 'incremental-sync',
        rowsAffected: 0,
        duration: 0,
      };
    }),
    get: vi.fn(),
    getAllLocalIds: vi.fn(),
    clearCache: vi.fn(),
  });
  return {
    makeTable,
    failing,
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

describe('ReplicationSyncProvider warmth (MYK9-3207)', () => {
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
    mocks.failing.clear();
    window.localStorage.setItem(ENTRY_VERSION_KEY, '20260620-authenticated-entry-results-view-v2');
    mocks.upload.mockReset().mockResolvedValue([]);
    mocks.entries.getAllLocalIds.mockReset().mockResolvedValue(new Set(['e1']));
    mocks.entries.clearCache.mockReset().mockResolvedValue(undefined);
    render(
      <NetworkStatusTestProvider value={{ isOnline: true, quality: null }}>
        <ReplicationSyncProvider autoSync={false} syncOnReconnect={false}>
          <Probe />
        </ReplicationSyncProvider>
      </NetworkStatusTestProvider>
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('is cold until a full pass finishes, then warm', async () => {
    await waitFor(() => expect(latest).not.toBeNull());
    expect(latest!.isReplicaWarm?.()).toBe(false);
    await act(async () => {
      await latest!.triggerSync();
    });
    expect(latest!.isReplicaWarm?.()).toBe(true);
  });

  it('is not warmed by a scoped pass', async () => {
    await waitFor(() => expect(latest).not.toBeNull());
    await act(async () => {
      await latest!.triggerSync([{ name: 'entries', scopeId: 'show-1' }]);
    });
    expect(latest!.isReplicaWarm?.()).toBe(false);
  });

  it('is cleared by a full pass with a failed table, and returns when a pass is clean again', async () => {
    await waitFor(() => expect(latest).not.toBeNull());
    await act(async () => {
      await latest!.triggerSync();
    });
    expect(latest!.isReplicaWarm?.()).toBe(true);

    mocks.failing.add('trials');
    await act(async () => {
      await latest!.triggerSync();
    });
    expect(latest!.isReplicaWarm?.()).toBe(false);

    mocks.failing.clear();
    await act(async () => {
      await latest!.triggerSync();
    });
    expect(latest!.isReplicaWarm?.()).toBe(true);
  });

  it('keeps the flag through a later scoped pass', async () => {
    await waitFor(() => expect(latest).not.toBeNull());
    await act(async () => {
      await latest!.triggerSync();
    });
    await act(async () => {
      await latest!.triggerSync([{ name: 'entries', scopeId: 'show-1' }]);
    });
    expect(latest!.isReplicaWarm?.()).toBe(true);
  });
});
