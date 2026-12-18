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
  const shortOnly = new Set<string>();
  const authListeners: Array<(event: string, session: unknown) => void> = [];
  const makeTable = (name: string) => ({
    name,
    setMutationManager: vi.fn(),
    sync: vi.fn(async () => {
      if (shortOnly.has(name)) {
        return {
          tableName: name,
          success: false,
          operation: 'incremental-sync',
          rowsAffected: 0,
          duration: 0,
          error: 'short',
          shortReplica: { expected: 5, actual: 3 },
        };
      }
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
    shortOnly,
    authListeners,
    upload: vi.fn(),
    entries: makeTable('entries'),
    armbands: makeTable('armbands'),
    trials: makeTable('trials'),
    dogs: makeTable('dogs'),
  };
});

vi.mock('@/services/database/supabaseClient', async () => ({
  supabase: {
    auth: {
      ...(await import('@/test/mocks/providerAuthSession')).providerAuthSessionStub,
      onAuthStateChange: (cb: (event: string, session: unknown) => void) => {
        mocks.authListeners.push(cb);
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
  replicatedTrialsTable: mocks.trials,
}));
vi.mock('@/services/replication/ReplicatedClassesTable', () => ({
  replicatedClassesTable: mocks.makeTable('classes'),
}));
vi.mock('@/services/replication/ReplicatedDogsTable', () => ({
  replicatedDogsTable: mocks.dogs,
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
    mocks.shortOnly.clear();
    mocks.authListeners.length = 0;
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

  it('is not warmed by a table that came back short', async () => {
    await waitFor(() => expect(latest).not.toBeNull());
    mocks.shortOnly.add('trials');
    await act(async () => {
      await latest!.triggerSync();
    });
    expect(latest!.isReplicaWarm?.()).toBe(false);
  });

  it('forgets warmth on sign-out', async () => {
    await waitFor(() => expect(latest).not.toBeNull());
    await act(async () => {
      await latest!.triggerSync();
    });
    expect(latest!.isReplicaWarm?.()).toBe(true);
    act(() => mocks.authListeners.forEach(cb => cb('SIGNED_OUT', null)));
    expect(latest!.isReplicaWarm?.()).toBe(false);
  });

  it('forgets warmth when a different user signs in without a sign-out', async () => {
    await waitFor(() => expect(latest).not.toBeNull());
    await act(async () => {
      await latest!.triggerSync();
    });
    act(() => mocks.authListeners.forEach(cb => cb('SIGNED_IN', { user: { id: 'u2' } })));
    expect(latest!.isReplicaWarm?.()).toBe(false);
  });

  it('keeps warmth through a token refresh for the same user', async () => {
    await waitFor(() => expect(latest).not.toBeNull());
    await act(async () => {
      await latest!.triggerSync();
    });
    act(() => mocks.authListeners.forEach(cb => cb('TOKEN_REFRESHED', { user: { id: 'u1' } })));
    expect(latest!.isReplicaWarm?.()).toBe(true);
  });

  it('a pass still running when the user changes does not warm the new user', async () => {
    await waitFor(() => expect(latest).not.toBeNull());
    let release!: () => void;
    const gate = new Promise<void>(resolve => (release = resolve));
    mocks.upload.mockImplementationOnce(async () => {
      await gate;
      return [];
    });
    let pass!: Promise<unknown>;
    act(() => {
      pass = latest!.triggerSync();
    });
    act(() => mocks.authListeners.forEach(cb => cb('SIGNED_IN', { user: { id: 'u2' } })));
    release();
    await act(async () => {
      await pass;
    });
    expect(latest!.isReplicaWarm?.()).toBe(false);
  });

  it('a pass still running at sign-out does not warm afterwards', async () => {
    await waitFor(() => expect(latest).not.toBeNull());
    let release!: () => void;
    const gate = new Promise<void>(resolve => (release = resolve));
    mocks.upload.mockImplementationOnce(async () => {
      await gate;
      return [];
    });
    let pass!: Promise<unknown>;
    act(() => {
      pass = latest!.triggerSync();
    });
    act(() => mocks.authListeners.forEach(cb => cb('SIGNED_OUT', null)));
    release();
    await act(async () => {
      await pass;
    });
    expect(latest!.isReplicaWarm?.()).toBe(false);
  });

  it('the one-table retry after a first-time failure never warms a replica another table left short', async () => {
    await waitFor(() => expect(latest).not.toBeNull());
    vi.useFakeTimers();
    try {
      mocks.shortOnly.add('dogs');
      mocks.failing.add('trials');
      await act(async () => {
        await latest!.triggerSync();
      });
      expect(latest!.isReplicaWarm?.()).toBe(false);

      // The provider schedules the retry itself, for the table that just failed for the first time.
      mocks.failing.clear();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(60_000);
      });
      expect(mocks.trials.sync).toHaveBeenCalledTimes(2);
      expect(mocks.dogs.sync).toHaveBeenCalledTimes(1);
      expect(latest!.isReplicaWarm?.()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});
