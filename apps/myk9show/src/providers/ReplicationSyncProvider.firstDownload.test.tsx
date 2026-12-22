/** MYK9-3354: a new device's first pass downloads in batches; a device with saved data does not. */
import { useEffect } from 'react';
import { act, waitFor } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NetworkStatusTestProvider } from '@/test/utils/NetworkStatusTestProvider';
import { expediteFirstDownload, resetFirstDownload } from '@/features/first-download/firstDownload';
import { useReplicationSync } from '@/hooks/useReplicationSync';
import type { ReplicationSyncContextValue } from '@/context/ReplicationSyncContext';

const mocks = vi.hoisted(() => {
  const gate = {
    inFlight: 0,
    peak: 0,
    started: [] as string[],
    waiting: [] as Array<() => void>,
    metadata: null as { lastIncrementalSyncAt: number } | null,
    failing: new Set<string>(),
  };
  const makeTable = (name: string) => ({
    name,
    setMutationManager: vi.fn(),
    sync: vi.fn(async () => {
      gate.started.push(name);
      gate.inFlight++;
      gate.peak = Math.max(gate.peak, gate.inFlight);
      await new Promise<void>(resolve => gate.waiting.push(resolve));
      gate.inFlight--;
      return {
        tableName: name,
        success: !gate.failing.has(name),
        operation: 'incremental-sync',
        rowsAffected: 0,
        duration: 0,
      };
    }),
    get: vi.fn(),
    getSyncMetadataOrThrow: vi.fn(async () => gate.metadata),
    getAllLocalIds: vi.fn(),
    clearCache: vi.fn(),
  });
  return {
    makeTable,
    gate,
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
const FIRST_BATCH = ['shows', 'trials', 'classes', 'clubs'];

describe('ReplicationSyncProvider first download (MYK9-3354)', () => {
  let latest: ReplicationSyncContextValue | null;

  function Probe() {
    const value = useReplicationSync();
    useEffect(() => {
      latest = value;
    });
    return null;
  }

  async function startPass() {
    render(
      <NetworkStatusTestProvider value={{ isOnline: true, quality: null }}>
        <ReplicationSyncProvider autoSync={false} syncOnReconnect={false}>
          <Probe />
        </ReplicationSyncProvider>
      </NetworkStatusTestProvider>
    );
    await waitFor(() => expect(latest).not.toBeNull());
    act(() => {
      void latest!.triggerSync();
    });
  }

  beforeEach(() => {
    latest = null;
    window.localStorage.clear();
    window.localStorage.setItem(ENTRY_VERSION_KEY, '20260620-authenticated-entry-results-view-v2');
    resetFirstDownload();
    // No random start delay.
    vi.spyOn(Math, 'random').mockReturnValue(0);
    mocks.gate.started.length = 0;
    mocks.gate.waiting.length = 0;
    mocks.gate.metadata = null;
    mocks.gate.failing.clear();
    mocks.upload.mockReset().mockResolvedValue([]);
    mocks.entries.getAllLocalIds.mockReset().mockResolvedValue(new Set());
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('holds the later batches back on a device with nothing saved, until hurried', async () => {
    await startPass();
    await waitFor(() => expect(mocks.gate.started).toEqual(FIRST_BATCH));
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(mocks.gate.started).toEqual(FIRST_BATCH);

    await act(async () => {
      expediteFirstDownload();
    });
    await act(async () => {
      for (let i = 0; i < 12; i++) {
        await waitFor(() => expect(mocks.gate.waiting.length).toBeGreaterThan(0));
        mocks.gate.waiting.shift()!();
      }
    });
    await waitFor(() => expect(latest!.status.isSyncing).toBe(false));
    expect(mocks.gate.started).toHaveLength(12);
  });

  it('publishes a failed table at once, while later batches are still held back', async () => {
    mocks.gate.failing.add('shows');
    await startPass();
    await waitFor(() => expect(mocks.gate.started).toEqual(FIRST_BATCH));
    await act(async () => {
      mocks.gate.waiting.shift()!();
    });
    await waitFor(() => expect(latest!.status.tablesStatus.shows).toBe('error'));
    expect(latest!.status.isSyncing).toBe(true);
    expect(mocks.gate.started).toEqual(FIRST_BATCH);
  });

  it('starts a device with saved data in table order with no batching', async () => {
    mocks.gate.metadata = { lastIncrementalSyncAt: 1 };
    await startPass();
    await waitFor(() =>
      expect(mocks.gate.started).toEqual(['shows', 'trials', 'classes', 'entries'])
    );
  });
});
