import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useEffect } from 'react';
import { act, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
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
    paperwork_prints: makeSyncSpy(),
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

const order: string[] = [];
const { authState, syncSpies, getEntryIds, getPendingCount, uploadPendingMutations } = hoisted;

vi.mock('@/services/replication/classEnrichmentCache', async importOriginal => ({
  ...(await importOriginal<typeof import('@/services/replication/classEnrichmentCache')>()),
  invalidateClassEnrichment: () => order.push('invalidate'),
}));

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

vi.mock('@/services/replication/ReplicatedPaperworkPrintsTable', () => ({
  replicatedPaperworkPrintsTable: {
    setMutationManager: vi.fn(),
    sync: hoisted.syncSpies.paperwork_prints,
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
import { useReplicationSync } from '@/hooks/useReplicationSync';
import { resetScopedReadLedger } from '../scopedReadLedger';

const seen: { status: ReturnType<typeof useReplicationSync>['status'] | null } = { status: null };
function StatusProbe() {
  const { status } = useReplicationSync();
  useEffect(() => {
    seen.status = status;
  }, [status]);
  return <div />;
}
function renderProvider() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <NetworkStatusTestProvider
        value={{
          isOnline: true,
          quality: null,
        }}
      >
        <ReplicationSyncProvider autoSync syncOnReconnect={false}>
          <StatusProbe />
        </ReplicationSyncProvider>
      </NetworkStatusTestProvider>
    </QueryClientProvider>
  );
}

function fakeSession(): Session {
  return { access_token: 'tok', user: { id: 'u1' } } as unknown as Session;
}

const settle = () => act(async () => {});
const nudge = (targets: Array<{ name: string; scopeId: string; needsReadAfter?: number }>) =>
  window.dispatchEvent(new CustomEvent('replication:sync-requested', { detail: { targets } }));

// MYK9-1304: realtime nudges sync only what changed, and never in parallel.
describe('ReplicationSyncProvider: scoped realtime nudges', () => {
  beforeEach(async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(2_000_000);
    authState.callback = null;
    getEntryIds.mockReset();
    getEntryIds.mockResolvedValue(new Set());
    getPendingCount.mockReset();
    getPendingCount.mockResolvedValue(0);
    uploadPendingMutations.mockReset();
    uploadPendingMutations.mockResolvedValue([]);
    window.localStorage.clear();
    resetScopedReadLedger();
    for (const spy of Object.values(syncSpies)) {
      spy.mockReset();
      spy.mockResolvedValue({ success: true, rowsAffected: 0 });
    }
    renderProvider();
    await act(async () => {
      authState.callback?.('INITIAL_SESSION', fakeSession());
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
    for (const spy of Object.values(syncSpies)) spy.mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('one entries nudge syncs only entries for that show, never the other tables', async () => {
    await act(async () => {
      nudge([{ name: 'entries', scopeId: 'show-1' }]);
    });
    await settle();

    expect(syncSpies.entries.mock.calls.map(call => call[0])).toEqual(['show-1']);
    for (const [name, spy] of Object.entries(syncSpies))
      if (name !== 'entries') expect(spy).not.toHaveBeenCalled();
  });

  it('announces only the tables a scoped pass downloaded, and nothing for a failed one (MYK9-3204)', async () => {
    const heard: Array<Array<{ name: string; scope?: string }>> = [];
    const listener = (event: Event) =>
      heard.push(
        (event as CustomEvent<{ tables: Array<{ name: string; scope?: string }> }>).detail.tables
      );
    window.addEventListener('replication:scoped-sync-complete', listener);
    try {
      await act(async () => {
        nudge([{ name: 'entries', scopeId: 'show-1' }]);
      });
      await settle();
      expect(heard).toEqual([[{ name: 'entries', scope: 'show-1' }]]);

      syncSpies.entries.mockResolvedValueOnce({ success: false, rowsAffected: 0 });
      await act(async () => {
        nudge([{ name: 'entries', scopeId: 'show-1' }]);
      });
      await settle();
      expect(heard).toHaveLength(1);
    } finally {
      window.removeEventListener('replication:scoped-sync-complete', listener);
    }
  });

  it('a scoped pass leaves lastFullSyncAt alone and a full pass stamps it (MYK9-3217)', async () => {
    const fullBefore = seen.status?.lastFullSyncAt?.getTime() ?? null;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
      nudge([{ name: 'entries', scopeId: 'show-1' }]);
    });
    await settle();
    expect(seen.status?.lastSyncAt?.getTime()).toBeGreaterThan(fullBefore ?? 0);
    expect(seen.status?.lastFullSyncAt?.getTime() ?? null).toBe(fullBefore);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
      window.dispatchEvent(new Event('replication:sync-requested'));
    });
    await settle();
    expect(seen.status?.lastFullSyncAt?.getTime()).toBeGreaterThan(fullBefore ?? 0);
  });

  it('a paperwork_prints nudge syncs that table scoped by show id', async () => {
    await act(async () => {
      nudge([{ name: 'paperwork_prints', scopeId: 'show-1' }]);
    });
    await settle();

    expect(syncSpies.paperwork_prints.mock.calls.map(call => call[0])).toEqual(['show-1']);
    expect(syncSpies.entries).not.toHaveBeenCalled();
  });

  it('nudges during an in-flight pass run one follow-up pass with the union, never in parallel', async () => {
    let releaseEntries: () => void = () => {};
    syncSpies.entries.mockImplementationOnce(
      () =>
        new Promise(resolve => {
          releaseEntries = () => resolve({ success: true, rowsAffected: 0 });
        })
    );
    await act(async () => {
      nudge([{ name: 'entries', scopeId: 'show-1' }]);
      await Promise.resolve();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(syncSpies.entries).toHaveBeenCalledTimes(1);

    await act(async () => {
      nudge([{ name: 'classes', scopeId: 'trial-1' }]);
      nudge([
        { name: 'classes', scopeId: 'trial-1' },
        { name: 'paperwork_prints', scopeId: 'show-1' },
      ]);
      await vi.advanceTimersByTimeAsync(10);
    });
    // Marked dirty, not started: nothing ran alongside the in-flight pass.
    expect(syncSpies.classes).not.toHaveBeenCalled();
    expect(syncSpies.paperwork_prints).not.toHaveBeenCalled();

    await act(async () => {
      releaseEntries();
      await vi.advanceTimersByTimeAsync(10);
    });
    await settle();

    expect(syncSpies.entries).toHaveBeenCalledTimes(1);
    expect(syncSpies.classes.mock.calls.map(call => call[0])).toEqual(['trial-1']);
    expect(syncSpies.paperwork_prints.mock.calls.map(call => call[0])).toEqual(['show-1']);
  });

  // MYK9-1327: a sync that ran while the pick was queued refilled the judge-name cache with the
  // old judge. The cache must be dropped BEFORE the post-upload class pull reads it.
  it('drops the judge-name cache before the post-upload sync when a set_class_judge uploaded', async () => {
    order.length = 0;
    syncSpies.classes.mockImplementation(async () => {
      order.push('sync');
      return { success: true, rowsAffected: 0 };
    });
    await act(async () => {
      window.dispatchEvent(
        new CustomEvent('replication:upload-complete', {
          detail: {
            tables: ['classes'],
            count: 1,
            mutations: [
              {
                tableName: 'classes',
                rowId: 'class-1',
                operation: 'UPDATE',
                rpcName: 'set_class_judge',
              },
            ],
          },
        })
      );
      await vi.advanceTimersByTimeAsync(2_000);
    });
    await settle();

    expect(order).toContain('sync');
    expect(order[0]).toBe('invalidate');
  });

  const uploadPick = () =>
    window.dispatchEvent(
      new CustomEvent('replication:upload-complete', {
        detail: {
          tables: ['classes'],
          count: 1,
          mutations: [
            {
              tableName: 'classes',
              rowId: 'class-1',
              operation: 'UPDATE',
              rpcName: 'set_class_judge',
            },
          ],
        },
      })
    );
  // Another table's upload asks for a full pass.
  const startFullPass = () =>
    act(async () => {
      window.dispatchEvent(
        new CustomEvent('replication:upload-complete', {
          detail: { tables: ['dogs'], count: 1 },
        })
      );
      await vi.advanceTimersByTimeAsync(2_000);
    });

  // MYK9-3633: a full pass already reading the classes can hold the row from before the pick.
  // `set_class_judge` moves no server version, so only a later read puts the new judge back.
  it('runs one more pass when a judge pick uploads while a full pass is reading', async () => {
    let finishRead!: () => void;
    const read = new Promise<void>(resolve => (finishRead = resolve));
    syncSpies.classes.mockClear();
    syncSpies.classes.mockImplementationOnce(async () => {
      await read;
      return { success: true, rowsAffected: 0 };
    });
    // Another table's upload asks for the full pass that is still reading when the pick lands.
    await startFullPass();
    await settle();
    expect(syncSpies.classes).toHaveBeenCalledTimes(1);

    await act(async () => {
      uploadPick();
    });
    await act(async () => {
      finishRead();
      await vi.advanceTimersByTimeAsync(2_000);
    });
    await settle();

    expect(syncSpies.classes).toHaveBeenCalledTimes(2);
  });

  it('runs no extra pass when the pass uploads the pick itself, before it reads', async () => {
    syncSpies.classes.mockClear();
    uploadPendingMutations.mockImplementationOnce(async () => {
      uploadPick();
      return [];
    });
    await startFullPass();
    await settle();

    expect(syncSpies.classes).toHaveBeenCalledTimes(1);
  });

  // MYK9-1930: the server gives a desk entry its entry form on the INSERT. A background or
  // backoff upload runs outside any provider pass, and the untargeted pass never downloads a
  // show's entries, so the upload itself must ask for that show's entries.
  it('pulls the show’s entries after an entries INSERT uploads', async () => {
    await act(async () => {
      window.dispatchEvent(
        new CustomEvent('replication:upload-complete', {
          detail: {
            tables: ['entries'],
            count: 1,
            mutations: [{ tableName: 'entries', rowId: 'late-1', operation: 'INSERT' }],
          },
        })
      );
      await vi.advanceTimersByTimeAsync(2_000);
    });
    await settle();

    expect(hoisted.getEntry).toHaveBeenCalledWith('late-1');
    expect(syncSpies.entries).toHaveBeenCalledWith('show-1', expect.anything());
  });

  it('leaves the judge-name cache alone for an upload without a set_class_judge', async () => {
    order.length = 0;
    await act(async () => {
      window.dispatchEvent(
        new CustomEvent('replication:upload-complete', {
          detail: {
            tables: ['classes'],
            count: 1,
            mutations: [{ tableName: 'classes', rowId: 'class-1', operation: 'UPDATE' }],
          },
        })
      );
      await vi.advanceTimersByTimeAsync(2_000);
    });
    await settle();

    expect(order).not.toContain('invalidate');
  });

  // MYK9-3338: a judge's device asks for every score twice, once for its own upload and once
  // for the broadcast of it. Only one of the two may read.
  const uploadScore = () =>
    window.dispatchEvent(
      new CustomEvent('replication:upload-complete', {
        detail: {
          tables: ['entries'],
          count: 1,
          mutations: [
            {
              tableName: 'entries',
              rowId: 'entry-1',
              operation: 'UPDATE',
              rpcName: 'ringside_update_entry',
            },
          ],
        },
      })
    );
  const broadcast = (needsReadAfter: number) =>
    nudge([
      { name: 'entries', scopeId: 'show-1', needsReadAfter },
      { name: 'classes', scopeId: 'trial-1', needsReadAfter },
    ]);
  const wait = (ms: number) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  const reads = () => [syncSpies.entries.mock.calls.length, syncSpies.classes.mock.calls.length];

  it('reads once when the own broadcast fires before the post-upload pass', async () => {
    await act(async () => void uploadScore());
    await wait(200);
    await act(async () => void broadcast(performance.now()));
    await wait(2_000);
    expect(reads()).toEqual([1, 1]);
  });

  it('reads once when the own broadcast fires after the post-upload pass', async () => {
    await act(async () => void uploadScore());
    await wait(200);
    const receivedAt = performance.now();
    await wait(2_000);
    expect(reads()).toEqual([1, 1]);
    await act(async () => void broadcast(receivedAt));
    await wait(100);
    expect(reads()).toEqual([1, 1]);
  });

  it('reads again for a change that arrived after the last read started', async () => {
    await act(async () => void uploadScore());
    await wait(2_000);
    await act(async () => void broadcast(performance.now()));
    await wait(100);
    expect(reads()).toEqual([2, 2]);
  });

  it('reads again when the covering read failed', async () => {
    syncSpies.entries.mockResolvedValueOnce({ success: false, rowsAffected: 0 });
    await act(async () => void uploadScore());
    await wait(200);
    const receivedAt = performance.now();
    await wait(2_000);
    await act(async () => void broadcast(receivedAt));
    await wait(100);
    expect(reads()).toEqual([2, 1]);
  });

  it('holds the post-upload pass of a device hidden after saving a score', async () => {
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    try {
      await act(async () => void uploadScore());
      await wait(2_000);
      expect(reads()).toEqual([0, 0]);

      visibility.mockReturnValue('visible');
      await act(async () => void document.dispatchEvent(new Event('visibilitychange')));
      await wait(20_000);
      expect(syncSpies.entries).toHaveBeenCalledWith('show-1', expect.anything());
      expect(syncSpies.classes).toHaveBeenCalledWith('trial-1', expect.anything());
    } finally {
      visibility.mockRestore();
    }
  });
});
