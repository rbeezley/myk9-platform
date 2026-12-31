import { describe, it, expect, vi, beforeEach } from 'vitest';

import { act, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { AuthChangeEvent, Session, Subscription } from '@supabase/supabase-js';
import { NetworkStatusTestProvider } from '@/test/utils/NetworkStatusTestProvider';

type AuthCallback = (event: AuthChangeEvent, session: Session | null) => void;

const hoisted = vi.hoisted(() => {
  const markRealtimeReconnected = vi.fn();
  const authState: { callback: AuthCallback | null } = { callback: null };
  const makeSyncSpy = () => vi.fn().mockResolvedValue({ success: true, rowsAffected: 0 });
  const syncSpies = {
    shows: makeSyncSpy(),
    trials: makeSyncSpy(),
    classes: makeSyncSpy(),
    entries: makeSyncSpy(),
    dogs: makeSyncSpy(),
    clubs: makeSyncSpy(),
    judge_assignments: makeSyncSpy(),
    armbands: makeSyncSpy(),
    waitlist_entries: makeSyncSpy(),
  };
  const getEntryIds = vi.fn().mockResolvedValue(new Set(['cached-entry']));
  const getPendingCount = vi.fn().mockResolvedValue(0);
  const uploadPendingMutations = vi.fn().mockResolvedValue([]);
  const getEntry = vi.fn().mockResolvedValue({ showId: 'show-1', classId: 'class-1' });
  const getClass = vi.fn().mockResolvedValue({ trialId: 'trial-1' });
  return {
    markRealtimeReconnected,
    authState,
    syncSpies,
    getEntryIds,
    getPendingCount,
    uploadPendingMutations,
    getEntry,
    getClass,
  };
});

const { authState, getPendingCount, uploadPendingMutations } = hoisted;

vi.mock('@/lib/notifications', () => ({
  notifications: {
    error: vi.fn(),
    info: vi.fn(),
    success: vi.fn(),
    warning: vi.fn(),
  },
}));

vi.mock('@/hooks/useStoreSubscriptions', () => ({
  useStoreSubscriptions: () => undefined,
}));

vi.mock('@/services/replication/ReplicatedShowsTable', () => ({
  replicatedShowsTable: { setMutationManager: vi.fn(), sync: hoisted.syncSpies.shows },
}));
vi.mock('@/services/replication/ReplicatedTrialsTable', () => ({
  replicatedTrialsTable: { setMutationManager: vi.fn(), sync: hoisted.syncSpies.trials },
}));
vi.mock('@/services/replication/ReplicatedClassesTable', () => ({
  replicatedClassesTable: {
    setMutationManager: vi.fn(),
    sync: hoisted.syncSpies.classes,
    get: hoisted.getClass,
  },
}));
vi.mock('@/services/replication/ReplicatedEntriesTable', () => ({
  replicatedEntriesTable: {
    setMutationManager: vi.fn(),
    sync: hoisted.syncSpies.entries,
    clearCache: vi.fn(),
    getAllLocalIds: hoisted.getEntryIds,
    get: hoisted.getEntry,
  },
}));
vi.mock('@/services/replication/ReplicatedDogsTable', () => ({
  replicatedDogsTable: { setMutationManager: vi.fn(), sync: hoisted.syncSpies.dogs },
}));
vi.mock('@/services/replication/ReplicatedDogRegistrationsTable', () => ({
  replicatedDogRegistrationsTable: {
    setMutationManager: vi.fn(),
    sync: vi.fn().mockResolvedValue({ success: true, rowsAffected: 0 }),
    subscribe: () => () => undefined,
  },
}));
vi.mock('@/services/replication/ReplicatedClubsTable', () => ({
  replicatedClubsTable: { setMutationManager: vi.fn(), sync: hoisted.syncSpies.clubs },
}));
vi.mock('@/services/replication/ReplicatedJudgeAssignmentsTable', () => ({
  replicatedJudgeAssignmentsTable: {
    setMutationManager: vi.fn(),
    sync: hoisted.syncSpies.judge_assignments,
  },
}));
vi.mock('@/services/replication/ReplicatedArmbandsTable', () => ({
  replicatedArmbandsTable: { setMutationManager: vi.fn(), sync: hoisted.syncSpies.armbands },
}));
vi.mock('@/services/replication/ReplicatedWaitlistEntriesTable', () => ({
  replicatedWaitlistEntriesTable: {
    setMutationManager: vi.fn(),
    sync: hoisted.syncSpies.waitlist_entries,
  },
}));

vi.mock('@/services/database/supabaseClient', async () => ({
  supabase: {
    auth: {
      ...(await import('@/test/mocks/providerAuthSession')).providerAuthSessionStub,
      onAuthStateChange: (cb: AuthCallback) => {
        hoisted.authState.callback = cb;
        return {
          data: {
            subscription: { unsubscribe: vi.fn() } as unknown as Subscription,
          },
        };
      },
    },
  },
}));

vi.mock(import('@myk9/replication'), async importOriginal => {
  const actual = await importOriginal();
  return {
    ...actual,
    markRealtimeReconnected: hoisted.markRealtimeReconnected,
    MutationManager: class {
      rowRefetchers = { register: () => () => undefined };
      uploadPendingMutations = hoisted.uploadPendingMutations;
      getPendingCount = hoisted.getPendingCount;
    } as unknown as typeof actual.MutationManager,
  };
});

import { ReplicationSyncProvider } from './../ReplicationSyncProvider';
import { registerMountedShow, resetMountedShows } from '@/providers/showScopeTargets';

function tree(isOnline: boolean, autoSync = false) {
  return (
    <NetworkStatusTestProvider value={{ isOnline, quality: null }}>
      <ReplicationSyncProvider autoSync={autoSync} syncOnReconnect>
        <div />
      </ReplicationSyncProvider>
    </NetworkStatusTestProvider>
  );
}

// MYK9-1301: coming back online is a reconnect, so the next pass counts rows.
describe('ReplicationSyncProvider: reconnect marks the remote count due', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authState.callback = null;
    getPendingCount.mockResolvedValue(0);
    uploadPendingMutations.mockResolvedValue([]);
    window.localStorage.clear();
    resetMountedShows();
  });

  it('marks a reconnect on offline to online, once, and not on mount', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrap = (online: boolean) => (
      <QueryClientProvider client={queryClient}>{tree(online)}</QueryClientProvider>
    );
    const view = render(wrap(true));
    await act(async () => {});
    expect(hoisted.markRealtimeReconnected).not.toHaveBeenCalled();

    view.rerender(wrap(false));
    await act(async () => {});
    expect(hoisted.markRealtimeReconnected).not.toHaveBeenCalled();

    view.rerender(wrap(true));
    await act(async () => {});
    expect(hoisted.markRealtimeReconnected).toHaveBeenCalledTimes(1);
  });

  // MYK9-3340: the download spreads across devices; queued scores do not wait for it.
  async function reconnectAuthenticated(pending: number, autoSync = false) {
    vi.spyOn(Math, 'random').mockReturnValue(0.999);
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrap = (online: boolean) => (
      <QueryClientProvider client={queryClient}>{tree(online, autoSync)}</QueryClientProvider>
    );
    const view = render(wrap(true));
    await act(async () => {
      authState.callback?.('INITIAL_SESSION', { user: { id: 'user-1' } } as Session);
    });
    view.rerender(wrap(false));
    await act(async () => {});
    getPendingCount.mockResolvedValue(pending);
    uploadPendingMutations.mockClear();
    view.rerender(wrap(true));
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 20));
    });
  }

  // MYK9-3841: the untargeted pass downloads no show's entries, and a change made while the
  // device was away sends no broadcast it can still hear.
  it('downloads the open show entries again after reconnecting', async () => {
    registerMountedShow('show-1');
    await reconnectAuthenticated(1);
    expect(hoisted.syncSpies.entries).toHaveBeenCalledWith('show-1', expect.anything());
  });

  it('uploads queued scores as soon as the device is back online', async () => {
    await reconnectAuthenticated(1);
    expect(uploadPendingMutations).toHaveBeenCalledTimes(1);
  });

  it('does not sync at once when nothing is queued', async () => {
    await reconnectAuthenticated(0);
    expect(uploadPendingMutations).not.toHaveBeenCalled();
  });

  // Production runs with autoSync on: its startup pass must not fire again on a reconnect.
  it('does not sync at once with automatic sync on', async () => {
    await reconnectAuthenticated(0, true);
    expect(uploadPendingMutations).not.toHaveBeenCalled();
  });
});
