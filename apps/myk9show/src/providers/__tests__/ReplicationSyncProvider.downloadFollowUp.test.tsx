import { describe, it, expect, vi, afterEach } from 'vitest';
import { useEffect } from 'react';
import { act, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query';
import type { AuthChangeEvent, Session, Subscription } from '@supabase/supabase-js';
import { NetworkStatusTestProvider } from '@/test/utils/NetworkStatusTestProvider';

type AuthCallback = (event: AuthChangeEvent, session: Session | null) => void;

const hoisted = vi.hoisted(() => {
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
    authState,
    syncSpies,
    getEntryIds,
    getPendingCount,
    uploadPendingMutations,
    getEntry,
    getClass,
  };
});

const { authState, syncSpies, getEntryIds, getPendingCount, uploadPendingMutations } = hoisted;

vi.mock('@/lib/notifications', () => ({
  notifications: {
    error: vi.fn(),
    info: vi.fn(),
    success: vi.fn(),
    warning: vi.fn(),
  },
}));

vi.mock('sonner', () => ({ toast: { dismiss: vi.fn() } }));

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
    MutationManager: class {
      rowRefetchers = { register: () => () => undefined };
      uploadPendingMutations = hoisted.uploadPendingMutations;
      getPendingCount = hoisted.getPendingCount;
    } as unknown as typeof actual.MutationManager,
  };
});

import { ReplicationSyncProvider } from '../ReplicationSyncProvider';
import type { ReplicationSyncContextValue } from '@/context/ReplicationSyncContext';
import { useReplicationSync } from '@/hooks/useReplicationSync';

let latestContext: ReplicationSyncContextValue | null = null;

function ContextProbe() {
  const value = useReplicationSync();
  useEffect(() => {
    latestContext = value;
  });
  return null;
}

let currentQueryClient: QueryClient | null = null;

function renderProvider() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  currentQueryClient = queryClient;
  return render(
    <QueryClientProvider client={queryClient}>
      <NetworkStatusTestProvider
        value={{
          isOnline: true,
          quality: null,
        }}
      >
        <ReplicationSyncProvider autoSync={false} syncOnReconnect={false}>
          <ContextProbe />
        </ReplicationSyncProvider>
      </NetworkStatusTestProvider>
    </QueryClientProvider>
  );
}

function fakeSession(): Session {
  return { access_token: 'tok', user: { id: 'u1' } } as unknown as Session;
}

function setVisibility(state: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
}

import { notifications } from '@/lib/notifications';
import { toast } from 'sonner';

const downloadToastCalls = () =>
  vi
    .mocked(notifications.error)
    .mock.calls.filter(([message]) => String(message).startsWith("We couldn't refresh"));
const failure = { success: false, error: 'permission denied' };

// MYK9-2748: a first-time download failure waits for ONE follow-up pass (10 to 20 s since
// MYK9-3198 added jitter), not the 60 s to 5 min poll, before it may toast. Random is pinned to 0
// (the 10 s floor) unless a test says otherwise; the follow-up retries only the failed tables.
describe('ReplicationSyncProvider: first download failure follow-up', () => {
  let randomSpy: ReturnType<typeof vi.spyOn> | undefined;

  async function startWithArmbandsFailing(runFullPass = true, random = 0) {
    randomSpy = vi.spyOn(Math, 'random').mockReturnValue(random);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(2_000_000);
    setVisibility('visible');
    authState.callback = null;
    getEntryIds.mockResolvedValue(new Set());
    getPendingCount.mockResolvedValue(0);
    uploadPendingMutations.mockResolvedValue([]);
    window.localStorage.clear();
    vi.mocked(notifications.error).mockClear();
    for (const spy of Object.values(syncSpies)) {
      spy.mockReset();
      spy.mockResolvedValue({ success: true, rowsAffected: 0 });
    }
    syncSpies.armbands.mockResolvedValueOnce(failure);
    renderProvider();
    await act(async () => {
      authState.callback?.('INITIAL_SESSION', fakeSession());
    });
    // autoSync is off, so this one explicit pass is the only startup pass.
    if (!runFullPass) return;
    await act(async () => {
      await latestContext?.triggerSync();
    });
  }

  afterEach(() => {
    randomSpy?.mockRestore();
    setVisibility('visible');
    vi.useRealTimers();
  });

  it('shows no download toast when the follow-up pass succeeds', async () => {
    await startWithArmbandsFailing();
    expect(syncSpies.armbands).toHaveBeenCalledTimes(1);
    expect(downloadToastCalls()).toHaveLength(0);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(11_000);
    });
    expect(syncSpies.armbands.mock.calls.length).toBeGreaterThan(1);
    expect(downloadToastCalls()).toHaveLength(0);
  });

  it('the follow-up retry of only the failed tables does not stamp lastFullSyncAt (MYK9-3217)', async () => {
    await startWithArmbandsFailing();
    const fullAt = latestContext?.status.lastFullSyncAt?.getTime();
    expect(fullAt).toBeDefined();
    const armbandCalls = syncSpies.armbands.mock.calls.length;

    await act(async () => {
      await vi.advanceTimersByTimeAsync(11_000);
    });
    expect(syncSpies.armbands.mock.calls.length).toBeGreaterThan(armbandCalls);
    expect(latestContext?.status.lastSyncAt?.getTime()).toBeGreaterThan(fullAt ?? 0);
    expect(latestContext?.status.lastFullSyncAt?.getTime()).toBe(fullAt);
  });

  it('toasts, with the unchanged wording, when the follow-up fails too', async () => {
    await startWithArmbandsFailing();
    syncSpies.armbands.mockResolvedValue(failure);
    expect(downloadToastCalls()).toHaveLength(0);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(11_000);
    });
    expect(downloadToastCalls()).toHaveLength(1);
    expect(downloadToastCalls()[0]?.[0]).toBe(
      "We couldn't refresh armband data. You can keep using the saved copy while we try again."
    );
  });

  it('toasts a scoped-pass failure at once and arms no follow-up', async () => {
    await startWithArmbandsFailing(false);
    syncSpies.entries.mockResolvedValue(failure);
    await act(async () => {
      await latestContext?.triggerSync([{ name: 'entries', scopeId: 'show-1' }]);
    });
    expect(downloadToastCalls()).toHaveLength(1);
    const entriesCalls = syncSpies.entries.mock.calls.length;

    await act(async () => {
      await vi.advanceTimersByTimeAsync(11_000);
    });
    expect(syncSpies.entries.mock.calls.length).toBe(entriesCalls);
    expect(syncSpies.armbands).not.toHaveBeenCalled();
  });

  it('runs the follow-up on its own, well before the 60 s poll', async () => {
    await startWithArmbandsFailing();
    const before = syncSpies.armbands.mock.calls.length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_500);
    });
    expect(syncSpies.armbands.mock.calls.length).toBe(before + 1);
  });

  it('retries only the table that failed, and waits longer when the jitter is high', async () => {
    await startWithArmbandsFailing(true, 0.999);
    const armbandsBefore = syncSpies.armbands.mock.calls.length;
    const entriesBefore = syncSpies.entries.mock.calls.length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_500);
    });
    expect(syncSpies.armbands.mock.calls.length).toBe(armbandsBefore);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(syncSpies.armbands.mock.calls.length).toBe(armbandsBefore + 1);
    expect(syncSpies.entries.mock.calls.length).toBe(entriesBefore);
  });

  it('keeps a full sync that arrives during a partial retry, and runs it afterwards', async () => {
    await startWithArmbandsFailing();
    let release: (value: unknown) => void = () => undefined;
    syncSpies.armbands.mockReturnValueOnce(
      new Promise(resolve => {
        release = resolve;
      })
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_500);
    });
    const showsBefore = syncSpies.shows.mock.calls.length;
    await act(async () => {
      void latestContext?.triggerSync();
    });
    expect(syncSpies.shows.mock.calls.length).toBe(showsBefore);
    await act(async () => {
      release({ success: true, rowsAffected: 0 });
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(syncSpies.shows.mock.calls.length).toBe(showsBefore + 1);
  });

  it('leaves the toast for a table the retry did not run', async () => {
    await startWithArmbandsFailing(false);
    syncSpies.armbands.mockReset();
    syncSpies.armbands.mockResolvedValue({ success: true, rowsAffected: 0 });
    syncSpies.dogs.mockResolvedValue(failure);
    await act(async () => {
      await latestContext?.triggerSync();
    });
    // dogs failed for the first time: no toast yet, a follow-up is armed.
    syncSpies.armbands.mockResolvedValueOnce(failure);
    await act(async () => {
      await latestContext?.triggerSync();
    });
    expect(downloadToastCalls()).toHaveLength(1);
    expect(String(downloadToastCalls()[0]?.[0])).toContain('dog');
    vi.mocked(toast.dismiss).mockClear();
    vi.mocked(notifications.error).mockClear();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(11_000);
    });
    // The armbands retry succeeded; dogs was not retried and still fails, so its toast is left
    // alone: not dismissed, and not popped up a second time after it timed out.
    expect(toast.dismiss).not.toHaveBeenCalled();
    expect(downloadToastCalls()).toHaveLength(0);
  });

  // MYK9-3215: the retry used to refresh only the retried table's own queries, so an open show
  // screen kept the rows read while armbands was missing.
  it('refreshes a mounted show-entries query when the follow-up retry recovers', async () => {
    await startWithArmbandsFailing();
    const entriesFn = vi.fn().mockResolvedValue([]);
    const observer = new QueryObserver(currentQueryClient as QueryClient, {
      queryKey: ['shows', 'show-1', 'entries'],
      queryFn: entriesFn,
      staleTime: 60_000,
    });
    const unsubscribe = observer.subscribe(() => undefined);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });
    const before = entriesFn.mock.calls.length;

    await act(async () => {
      await vi.advanceTimersByTimeAsync(11_000);
    });
    expect(entriesFn.mock.calls.length).toBeGreaterThan(before);
    unsubscribe();
  });

  it('leaves a mounted show-entries query alone when the follow-up retry fails again', async () => {
    await startWithArmbandsFailing();
    syncSpies.armbands.mockResolvedValue(failure);
    const entriesFn = vi.fn().mockResolvedValue([]);
    const observer = new QueryObserver(currentQueryClient as QueryClient, {
      queryKey: ['shows', 'show-1', 'entries'],
      queryFn: entriesFn,
      staleTime: 60_000,
    });
    const unsubscribe = observer.subscribe(() => undefined);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });
    const before = entriesFn.mock.calls.length;

    await act(async () => {
      await vi.advanceTimersByTimeAsync(11_000);
    });
    expect(entriesFn.mock.calls.length).toBe(before);
    unsubscribe();
  });

  it('counts both tables when the retried one fails again beside an untouched failure', async () => {
    await startWithArmbandsFailing(false);
    syncSpies.armbands.mockReset();
    syncSpies.armbands.mockResolvedValue({ success: true, rowsAffected: 0 });
    syncSpies.dogs.mockResolvedValue(failure);
    await act(async () => {
      await latestContext?.triggerSync();
    });
    syncSpies.armbands.mockResolvedValue(failure);
    await act(async () => {
      await latestContext?.triggerSync();
    });
    vi.mocked(notifications.error).mockClear();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(11_000);
    });
    const message = String(downloadToastCalls().at(-1)?.[0]);
    expect(message).toContain('dog');
    expect(message).toContain('1 more area also needs');
  });
});
