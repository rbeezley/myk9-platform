/**
 * MYK9-3015: one device never runs more than MAX_PARALLEL_TABLE_DOWNLOADS table downloads at
 * once, starts them in table order, and an aborted pass never starts the queued ones.
 */
import { useEffect } from 'react';
import { act, waitFor } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NetworkStatusTestProvider } from '@/test/utils/NetworkStatusTestProvider';
import { useReplicationSync } from '@/hooks/useReplicationSync';
import type { ReplicationSyncContextValue } from '@/context/ReplicationSyncContext';

const mocks = vi.hoisted(() => {
  const gate = {
    inFlight: 0,
    peak: 0,
    started: [] as string[],
    waiting: [] as Array<() => void>,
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

import { ReplicationSyncProvider, MAX_PARALLEL_TABLE_DOWNLOADS } from './ReplicationSyncProvider';

const ENTRY_VERSION_KEY = 'myk9:entry-result-replica-version';

describe('ReplicationSyncProvider download cap (MYK9-3015)', () => {
  let latest: ReplicationSyncContextValue | null;

  function Probe() {
    const value = useReplicationSync();
    useEffect(() => {
      latest = value;
    });
    return null;
  }

  function mount() {
    render(
      <NetworkStatusTestProvider value={{ isOnline: true, quality: null }}>
        <ReplicationSyncProvider autoSync={false} syncOnReconnect={false}>
          <Probe />
        </ReplicationSyncProvider>
      </NetworkStatusTestProvider>
    );
  }

  beforeEach(() => {
    latest = null;
    window.localStorage.setItem(ENTRY_VERSION_KEY, '20260620-authenticated-entry-results-view-v2');
    mocks.gate.inFlight = 0;
    mocks.gate.peak = 0;
    mocks.gate.started.length = 0;
    mocks.gate.waiting.length = 0;
    mocks.upload.mockReset().mockResolvedValue([]);
    mocks.entries.getAllLocalIds.mockReset().mockResolvedValue(new Set(['e1']));
    mocks.entries.clearCache.mockReset().mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps at most the cap in flight, in table order, and finishes all 12', async () => {
    mount();
    await waitFor(() => expect(latest).not.toBeNull());
    let pass: Promise<void> | undefined;
    act(() => {
      pass = latest!.triggerSync();
    });

    await waitFor(() => expect(mocks.gate.started.length).toBe(MAX_PARALLEL_TABLE_DOWNLOADS));
    expect(mocks.gate.started).toEqual(['shows', 'trials', 'classes', 'entries']);
    expect(mocks.gate.inFlight).toBe(MAX_PARALLEL_TABLE_DOWNLOADS);

    // Release one at a time; each release starts exactly one more.
    for (let done = 0; done < 12; done++) {
      await waitFor(() => expect(mocks.gate.waiting.length).toBeGreaterThan(0));
      await act(async () => {
        mocks.gate.waiting.shift()!();
      });
    }
    await act(async () => {
      await pass;
    });

    expect(mocks.gate.peak).toBe(MAX_PARALLEL_TABLE_DOWNLOADS);
    expect(mocks.gate.started).toHaveLength(12);
    expect(latest!.status.isSyncing).toBe(false);
  });

  it('shares the cap with single-table syncs fired during a pass', async () => {
    mount();
    await waitFor(() => expect(latest).not.toBeNull());
    act(() => {
      void latest!.triggerSync();
    });
    await waitFor(() => expect(mocks.gate.started.length).toBe(MAX_PARALLEL_TABLE_DOWNLOADS));

    act(() => {
      void latest!.syncTable('dogs');
      void latest!.syncTable('clubs');
    });
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(mocks.gate.inFlight).toBe(MAX_PARALLEL_TABLE_DOWNLOADS);

    await act(async () => {
      for (let i = 0; i < 14; i++) {
        await waitFor(() => expect(mocks.gate.waiting.length).toBeGreaterThan(0));
        mocks.gate.waiting.shift()!();
      }
    });
    expect(mocks.gate.peak).toBe(MAX_PARALLEL_TABLE_DOWNLOADS);
  });

  it('does not start queued tables once the pass is aborted by going offline', async () => {
    mocks.upload.mockResolvedValue([]);
    function Wrapper({ online }: { online: boolean }) {
      return (
        <NetworkStatusTestProvider value={{ isOnline: online, quality: null }}>
          <ReplicationSyncProvider autoSync={false} syncOnReconnect={false}>
            <Probe />
          </ReplicationSyncProvider>
        </NetworkStatusTestProvider>
      );
    }
    const view = render(<Wrapper online />);
    await waitFor(() => expect(latest).not.toBeNull());
    act(() => {
      void latest!.triggerSync();
    });
    await waitFor(() => expect(mocks.gate.started.length).toBe(MAX_PARALLEL_TABLE_DOWNLOADS));

    view.rerender(<Wrapper online={false} />);
    await act(async () => {
      for (const release of mocks.gate.waiting.splice(0)) release();
    });
    await waitFor(() => expect(latest!.status.isSyncing).toBe(false));
    expect(mocks.gate.started).toHaveLength(MAX_PARALLEL_TABLE_DOWNLOADS);
  });
});
