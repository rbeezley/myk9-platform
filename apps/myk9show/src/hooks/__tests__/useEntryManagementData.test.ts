import { act, renderHook, waitFor } from '@/test/utils/testUtils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  mapSecretaryEntryToEntryManagementEntry,
  useEntryManagementData,
} from '../useEntryManagementData';
import { useUserStore } from '@/store/userStore';
import { PaymentStatus } from '@/types/show-registration-types';

const mocks = vi.hoisted(() => ({
  getSecretaryShows: vi.fn(),
  getShowById: vi.fn(),
  getEntriesForShow: vi.fn(),
  useAuthContext: vi.fn(),
  triggerSync: vi.fn(),
  syncTable: vi.fn(),
  syncStatus: {
    isSyncing: false,
    lastSyncAt: null as Date | null,
    error: null as string | null,
    tablesStatus: { entries: 'success' as 'idle' | 'syncing' | 'success' | 'error' },
  },
  supabase: {
    from: vi.fn(() => ({
      select: vi.fn().mockReturnThis(),
      in: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      order: vi.fn().mockResolvedValue({ data: [], error: null }),
    })),
  },
}));

vi.mock('@/services/database/shows', () => ({
  getSecretaryShows: mocks.getSecretaryShows,
  getShowById: mocks.getShowById,
}));

vi.mock('@/services/database/entries', async importOriginal => {
  const actual = await importOriginal<typeof import('@/services/database/entries')>();
  return { ...actual, getEntriesForShow: mocks.getEntriesForShow };
});

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: mocks.useAuthContext,
}));

vi.mock('@/hooks/useReplicationSync', () => ({
  useReplicationSync: () => ({
    status: mocks.syncStatus,
    triggerSync: mocks.triggerSync,
    syncTable: mocks.syncTable,
  }),
}));

vi.mock('@/services/database/supabaseClient', () => ({
  supabase: mocks.supabase,
}));

vi.mock('@/services/LoggingService', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

function makeShow(id = 'show-1') {
  return { id, name: `Show ${id}`, start_date: '2026-06-01', end_date: '2026-06-02' };
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.removeItem('myk9show:entryMgmt:lastShowId');
  mocks.useAuthContext.mockReturnValue({ user: { id: 'sec-1' }, hasRole: vi.fn() });
  mocks.getSecretaryShows.mockResolvedValue({ data: [makeShow()], error: null });
  mocks.getEntriesForShow.mockResolvedValue({ data: [], error: null });
  mocks.triggerSync.mockResolvedValue(undefined);
  mocks.syncTable.mockResolvedValue(undefined);
  mocks.syncStatus = {
    isSyncing: false,
    lastSyncAt: null,
    error: null,
    tablesStatus: { entries: 'success' },
  };
  // Default: getShowById returns the show for missing-show deep links.
  mocks.getShowById.mockResolvedValue({ data: makeShow(), error: null });
});

describe('useEntryManagementData', () => {
  it('maps pull reconciliation reason, timing, and persisted decision', () => {
    const entry = mapSecretaryEntryToEntryManagementEntry(
      {
        id: 'pulled-1',
        show_id: 'show-1',
        entry_status: 'scratched',
        special_requests: 'Crate near ring',
        withdrawal_reason: 'Dog is sore',
        withdrawn_at: '2026-06-02T04:30:00Z',
        refund_decision: 'denied',
        trial: { trial_type: 'Scent Work', timezone: 'America/Chicago' },
        dog: null,
        class: null,
        registration: null,
      } as never,
      '2026-06-01',
      null,
      'America/Chicago'
    );

    expect(entry.pullReason).toBe('Dog is sore');
    expect(entry.pullTiming).toBe('before_close');
    expect(entry.refundDecision).toBe('denied');
  });

  it('leaves pull timing unset while the show zone is unknown, whatever the entered trial says', () => {
    const entry = mapSecretaryEntryToEntryManagementEntry(
      {
        id: 'pulled-2',
        show_id: 'show-1',
        entry_status: 'scratched',
        withdrawn_at: '2026-06-01T23:00:00Z',
        trial: { trial_type: 'Scent Work', timezone: 'Pacific/Honolulu' },
        dog: null,
        class: null,
        registration: null,
      } as never,
      '2026-06-01',
      '17:00',
      null
    );

    expect(entry.pullTiming).toBeNull();
  });

  it('labels a 6 PM Chicago pull after a 5 PM Chicago close as after close', () => {
    const entry = mapSecretaryEntryToEntryManagementEntry(
      {
        id: 'pulled-3',
        show_id: 'show-1',
        entry_status: 'scratched',
        withdrawn_at: '2026-06-01T23:00:00Z',
        trial: { trial_type: 'Scent Work', timezone: 'Pacific/Honolulu' },
        dog: null,
        class: null,
        registration: null,
      } as never,
      '2026-06-01',
      '17:00',
      'America/Chicago'
    );

    expect(entry.pullTiming).toBe('after_close');
  });

  it('does not mislabel special requests as a pull reason', () => {
    const entry = mapSecretaryEntryToEntryManagementEntry(
      {
        id: 'pulled-without-reason',
        show_id: 'show-1',
        entry_status: 'scratched',
        special_requests: 'Crate near ring',
        withdrawal_reason: null,
        dog: null,
        class: null,
        registration: null,
        trial: null,
      } as never,
      '2026-06-01'
    );

    expect(entry.pullReason).toBeNull();
    expect(entry.notes).toBe('Crate near ring');
  });

  /**
   * MYK9-639. The whole restructure hangs on ONE hop: `loadEntries` runs its
   * mapped rows through `withEntryManagementMoneyRoots` before they reach
   * state. Every predicate, badge, gate and total downstream is correct only
   * because of that call, and a unit test of the resolver cannot see it being
   * removed. This drives the real hook with the real mapper and asserts the
   * destination row that comes OUT.
   */
  it('resolves a move-up destination to the money its source holds', async () => {
    mocks.getEntriesForShow.mockResolvedValue({
      data: [
        {
          id: 'source-1',
          show_id: 'show-1',
          entry_status: 'moved',
          payment_status: 'paid',
          entry_fee: 35,
          payment_method: 'check',
          dog: null,
          class: null,
          registration: null,
          trial: null,
        },
        {
          id: 'destination-1',
          show_id: 'show-1',
          entry_status: 'confirmed',
          payment_status: 'pending',
          entry_fee: 0,
          payment_method: null,
          moved_from_entry_id: 'source-1',
          dog: null,
          class: null,
          registration: null,
          trial: null,
        },
      ],
      error: null,
    });

    const { result } = renderHook(() => useEntryManagementData());
    await waitFor(() => expect(result.current.isLoadingShows).toBe(false));

    act(() => result.current.setSelectedShowId('show-1'));

    await waitFor(() => expect(result.current.entries).toHaveLength(2));

    const destination = result.current.entries.find(entry => entry.id === 'destination-1');
    expect(destination?.moneyRootEntryId).toBe('source-1');
    expect(destination?.totalFee).toBe(35);
    expect(destination?.paymentStatus).toBe(PaymentStatus.PAID_ONLINE);
    expect(destination?.rawPaymentStatus).toBe('paid');
    expect(destination?.paymentMethod).toBe('check');
    expect(destination?.moneyRootUnresolved).toBeFalsy();
  });

  it('flags a destination whose source did not come back in the read', async () => {
    mocks.getEntriesForShow.mockResolvedValue({
      data: [
        {
          id: 'destination-1',
          show_id: 'show-1',
          entry_status: 'confirmed',
          payment_status: 'pending',
          entry_fee: 0,
          moved_from_entry_id: 'source-that-is-not-here',
          dog: null,
          class: null,
          registration: null,
          trial: null,
        },
      ],
      error: null,
    });

    const { result } = renderHook(() => useEntryManagementData());
    await waitFor(() => expect(result.current.isLoadingShows).toBe(false));

    act(() => result.current.setSelectedShowId('show-1'));

    await waitFor(() => expect(result.current.entries).toHaveLength(1));

    expect(result.current.entries[0]?.moneyRootUnresolved).toBe(true);
  });

  it('re-resolves an owner name when the saved directory arrives after the entries were mapped (MYK9-2265)', async () => {
    useUserStore.setState({ users: [], people: [] });
    mocks.getEntriesForShow.mockResolvedValue({
      data: [
        {
          id: 'entry-1',
          show_id: 'show-1',
          entry_status: 'confirmed',
          dog: { name: 'Rex', owner: { id: 'owner-9', first_name: null, last_name: null } },
          class: null,
          registration: null,
          trial: null,
        },
      ],
      error: null,
    });
    const { result } = renderHook(() => useEntryManagementData());
    await waitFor(() => expect(result.current.isLoadingShows).toBe(false));
    act(() => result.current.setSelectedShowId('show-1'));
    await waitFor(() => expect(result.current.entries).toHaveLength(1));
    expect(result.current.entries[0]?.ownerName).toBe('Owner name not on this device');

    act(() =>
      useUserStore.setState({
        users: [{ id: 'owner-9', firstName: 'Dana', lastName: 'Directory' }],
      })
    );
    expect(result.current.entries[0]?.ownerName).toBe('Dana Directory');
    expect(mocks.getEntriesForShow).toHaveBeenCalledTimes(1);
    useUserStore.setState({ users: [], people: [] });
  });

  it('loads shows on mount', async () => {
    const { result } = renderHook(() => useEntryManagementData());
    await waitFor(() => expect(result.current.isLoadingShows).toBe(false));
    expect(mocks.getSecretaryShows).toHaveBeenCalledTimes(1);
    expect(result.current.shows).toHaveLength(1);
  });

  it('loads entries when selectedShowId is set', async () => {
    const { result } = renderHook(() => useEntryManagementData());
    await waitFor(() => expect(result.current.isLoadingShows).toBe(false));

    act(() => result.current.setSelectedShowId('show-1'));

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(mocks.getEntriesForShow).toHaveBeenCalledWith('show-1');
  });

  it('keeps the rows on screen while it reloads the same show, and loads afresh for another', async () => {
    const { result } = renderHook(() => useEntryManagementData());
    await waitFor(() => expect(result.current.isLoadingShows).toBe(false));
    act(() => result.current.setSelectedShowId('show-1'));
    await waitFor(() => expect(result.current.loadedEntriesShowId).toBe('show-1'));

    // Every replica sync reloads the show. Showing the loading state for it unmounted the list.
    let finishReload: (value: { data: unknown[]; error: null }) => void = () => {};
    mocks.getEntriesForShow.mockReturnValueOnce(
      new Promise(resolve => {
        finishReload = resolve;
      })
    );
    let reload: Promise<void> = Promise.resolve();
    act(() => {
      reload = result.current.loadEntries('show-1');
    });
    expect(result.current.isLoading).toBe(false);
    await act(async () => {
      finishReload({ data: [], error: null });
      await reload;
    });

    // A different show has nothing of its own on screen yet, so it does show the loading state.
    mocks.getEntriesForShow.mockReturnValueOnce(new Promise(() => {}));
    act(() => {
      void result.current.loadEntries('show-2');
    });
    expect(result.current.isLoading).toBe(true);
  });

  it('shows the loading state again for a retry after a failed reload', async () => {
    const { result } = renderHook(() => useEntryManagementData());
    await waitFor(() => expect(result.current.isLoadingShows).toBe(false));
    act(() => result.current.setSelectedShowId('show-1'));
    await waitFor(() => expect(result.current.loadedEntriesShowId).toBe('show-1'));

    mocks.getEntriesForShow.mockResolvedValueOnce({ data: null, error: new Error('read failed') });
    await act(async () => {
      await result.current.loadEntries('show-1');
    });
    expect(result.current.loadError).not.toBeNull();

    mocks.getEntriesForShow.mockReturnValueOnce(new Promise(() => {}));
    act(() => {
      void result.current.loadEntries('show-1');
    });
    expect(result.current.isLoading).toBe(true);
  });

  const row = (id: string, showId: string) => ({
    id,
    show_id: showId,
    entry_status: 'pending',
    payment_status: 'pending',
    entry_fee: 25,
    dog: null,
    class: null,
    registration: null,
    trial: null,
  });

  /** show-1's read waits for the returned controls; every other show answers at once. */
  function holdShow1Read() {
    const show1: {
      finish: (value: { data: unknown[]; error: null }) => void;
      fail: (err: Error) => void;
    } = { finish: () => {}, fail: () => {} };
    mocks.getEntriesForShow.mockImplementation((showId: string) =>
      showId === 'show-1'
        ? new Promise((resolve, reject) => {
            show1.finish = resolve;
            show1.fail = reject;
          })
        : Promise.resolve({ data: [row('entry-b', 'show-2')], error: null })
    );
    return show1;
  }

  it('never lets a slow read of the previous show replace the show switched to', async () => {
    const show1 = holdShow1Read();
    const { result } = renderHook(() => useEntryManagementData());
    await waitFor(() => expect(result.current.isLoadingShows).toBe(false));

    act(() => result.current.setSelectedShowId('show-1'));
    act(() => result.current.setSelectedShowId('show-2'));
    await waitFor(() => expect(result.current.loadedEntriesShowId).toBe('show-2'));

    await act(async () => {
      show1.finish({ data: [row('entry-a', 'show-1')], error: null });
    });

    expect(result.current.entries.map(entry => entry.id)).toEqual(['entry-b']);
    expect(result.current.loadedEntriesShowId).toBe('show-2');
    expect(result.current.isLoading).toBe(false);
  });

  it('never lets a failed read of the previous show put an error over the show switched to', async () => {
    const show1 = holdShow1Read();
    const { result } = renderHook(() => useEntryManagementData());
    await waitFor(() => expect(result.current.isLoadingShows).toBe(false));

    act(() => result.current.setSelectedShowId('show-1'));
    act(() => result.current.setSelectedShowId('show-2'));
    await waitFor(() => expect(result.current.loadedEntriesShowId).toBe('show-2'));

    await act(async () => {
      show1.fail(new Error('network'));
    });

    expect(result.current.loadError).toBeNull();
    expect(result.current.entries.map(entry => entry.id)).toEqual(['entry-b']);
    expect(result.current.isLoading).toBe(false);
  });

  it('drops a read still in flight when the show is cleared', async () => {
    const show1 = holdShow1Read();
    const { result } = renderHook(() => useEntryManagementData());
    await waitFor(() => expect(result.current.isLoadingShows).toBe(false));

    act(() => result.current.setSelectedShowId('show-1'));
    await waitFor(() => expect(result.current.isLoading).toBe(true));
    act(() => result.current.setSelectedShowId(''));
    expect(result.current.isLoading).toBe(false);

    await act(async () => {
      show1.finish({ data: [row('entry-a', 'show-1')], error: null });
    });

    expect(result.current.entries).toEqual([]);
    expect(result.current.loadedEntriesShowId).toBeNull();
    expect(result.current.isLoading).toBe(false);
  });

  it('marks an empty load authoritative after entry replication has succeeded', async () => {
    const { result } = renderHook(() => useEntryManagementData());
    await waitFor(() => expect(result.current.isLoadingShows).toBe(false));

    act(() => result.current.setSelectedShowId('show-1'));

    await waitFor(() => expect(result.current.loadedEntriesShowId).toBe('show-1'));
    expect(result.current.entries).toEqual([]);
  });

  it('keeps an empty cold-replica load unvalidated until sync recovery', async () => {
    mocks.syncStatus = {
      isSyncing: false,
      lastSyncAt: null,
      error: null,
      tablesStatus: { entries: 'idle' },
    };

    const { result } = renderHook(() => useEntryManagementData());
    await waitFor(() => expect(result.current.isLoadingShows).toBe(false));

    act(() => result.current.setSelectedShowId('show-1'));

    await waitFor(() => expect(mocks.getEntriesForShow).toHaveBeenCalledWith('show-1'));
    expect(result.current.loadedEntriesShowId).toBeNull();
  });

  it('surfaces a retryable plain-English message when entries cannot be loaded', async () => {
    mocks.getEntriesForShow.mockResolvedValue({
      data: null,
      error: new Error("We couldn't load entries for this show. Please retry."),
    });

    const { result } = renderHook(() => useEntryManagementData());
    await waitFor(() => expect(result.current.isLoadingShows).toBe(false));
    act(() => result.current.setSelectedShowId('show-1'));
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.loadError).toBe("We couldn't load entries for this show. Please retry.");
    expect(result.current.entries).toEqual([]);
  });

  it('requests replication recovery after a cold load fails', async () => {
    mocks.syncStatus = {
      isSyncing: false,
      lastSyncAt: null,
      error: null,
      tablesStatus: { entries: 'idle' },
    };
    mocks.getEntriesForShow.mockResolvedValue({
      data: null,
      error: new Error("We couldn't load entries for this show. Please retry."),
    });

    const { result } = renderHook(() => useEntryManagementData());
    await waitFor(() => expect(result.current.isLoadingShows).toBe(false));
    act(() => result.current.setSelectedShowId('show-1'));

    await waitFor(() => expect(mocks.triggerSync).toHaveBeenCalledTimes(1));
  });

  it('requests replication sync when the selected show loads from an empty idle entries replica', async () => {
    mocks.syncStatus = {
      isSyncing: false,
      lastSyncAt: null,
      error: null,
      tablesStatus: { entries: 'idle' },
    };

    const { result } = renderHook(() => useEntryManagementData());
    await waitFor(() => expect(result.current.isLoadingShows).toBe(false));

    act(() => result.current.setSelectedShowId('show-1'));

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    await waitFor(() => expect(mocks.triggerSync).toHaveBeenCalledTimes(1));
  });

  it('reloads entries after replication sync completes', async () => {
    mocks.getEntriesForShow.mockResolvedValueOnce({ data: [], error: null }).mockResolvedValueOnce({
      data: [
        {
          id: 'entry-after-sync',
          show_id: 'show-1',
          dog: null,
          class: null,
          registration: null,
        },
      ],
      error: null,
    });
    mocks.syncStatus = {
      isSyncing: false,
      lastSyncAt: null,
      error: null,
      tablesStatus: { entries: 'syncing' },
    };

    const { result, rerender } = renderHook(() => useEntryManagementData());
    await waitFor(() => expect(result.current.isLoadingShows).toBe(false));

    act(() => result.current.setSelectedShowId('show-1'));
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    mocks.syncStatus = {
      isSyncing: false,
      lastSyncAt: new Date('2026-06-13T03:00:00.000Z'),
      error: null,
      tablesStatus: { entries: 'success' },
    };
    rerender();

    await waitFor(() => expect(result.current.entries[0]?.id).toBe('entry-after-sync'));
    expect(mocks.getEntriesForShow).toHaveBeenCalledTimes(2);
  });

  it('applies initialShowId from URL param once shows are loaded', async () => {
    const { result } = renderHook(() => useEntryManagementData('show-1'));
    await waitFor(() => expect(result.current.selectedShowId).toBe('show-1'));
    expect(mocks.getEntriesForShow).toHaveBeenCalledWith('show-1');
  });

  it('deep-links to a show not yet in the list by fetching it from the server', async () => {
    mocks.getSecretaryShows.mockResolvedValue({ data: [], error: null });
    mocks.getShowById.mockResolvedValue({ data: makeShow('show-deeplink'), error: null });

    const { result } = renderHook(() => useEntryManagementData('show-deeplink'));
    await waitFor(() => expect(result.current.selectedShowId).toBe('show-deeplink'));
    expect(mocks.getShowById).toHaveBeenCalledWith('show-deeplink');
    expect(result.current.shows.some(s => s.id === 'show-deeplink')).toBe(true);
  });

  it('waits for the secretary show list before fetching a missing deep-link show', async () => {
    let resolveShows!: (value: { data: ReturnType<typeof makeShow>[]; error: null }) => void;
    mocks.getSecretaryShows.mockImplementation(
      () => new Promise(resolve => (resolveShows = resolve))
    );
    mocks.getShowById.mockResolvedValue({ data: makeShow('show-deeplink'), error: null });

    const { result } = renderHook(() => useEntryManagementData('show-deeplink'));

    await waitFor(() => expect(result.current.isLoadingShows).toBe(true));
    expect(mocks.getShowById).not.toHaveBeenCalled();

    act(() => resolveShows({ data: [], error: null }));

    await waitFor(() => expect(mocks.getShowById).toHaveBeenCalledWith('show-deeplink'));
    await waitFor(() => expect(result.current.selectedShowId).toBe('show-deeplink'));
  });

  it('cancels the deep-link fetch when unmounted before it resolves', async () => {
    mocks.getSecretaryShows.mockResolvedValue({ data: [], error: null });

    let resolveFetch!: (v: unknown) => void;
    mocks.getShowById.mockImplementation(() => new Promise(res => (resolveFetch = res)));

    const { result, unmount } = renderHook(() => useEntryManagementData('show-deeplink'));
    // Give the effect time to fire and start the fetch
    await waitFor(() => expect(mocks.getShowById).toHaveBeenCalled());

    // Unmount before the fetch resolves
    unmount();

    // Resolve the fetch after unmount
    resolveFetch({ data: makeShow('show-deeplink'), error: null });

    // selectedShowId should never have been set (cancelled = true path)
    expect(result.current.selectedShowId).toBe('');
  });

  it('resolves owner/handler names from joins when the legacy handler text is empty', async () => {
    // Webhook-created entries (online Stripe payments) set handler_id but never
    // the legacy `handler` text column — the secretary list must fall back to
    // the joined person records instead of showing "Unknown"/"Not specified".
    mocks.getEntriesForShow.mockResolvedValue({
      data: [
        {
          id: 'e1',
          show_id: 'show-1',
          handler: null,
          handler_id: 'p1',
          handler_person: { id: 'p1', first_name: 'Richard', last_name: 'Beezley' },
          trial: { trial_type: 'Agility' },
          dog: {
            id: 'd1',
            name: 'Alpha 1',
            call_name: 'Alpha',
            breed: 'Mixed Breed',
            owner: { id: 'p1', first_name: 'Richard', last_name: 'Beezley', email: 'r@x.com' },
          },
          class: { id: 'class-1', name: 'Standard', class_number: '101' },
          registration: null,
        },
        {
          // Mail-in path: legacy handler text only — must still win as fallback.
          id: 'e2',
          show_id: 'show-1',
          handler: 'Jane Mailin',
          handler_person: null,
          dog: null,
          class: null,
          registration: null,
        },
      ],
      error: null,
    });

    const { result } = renderHook(() => useEntryManagementData());
    await waitFor(() => expect(result.current.isLoadingShows).toBe(false));
    act(() => result.current.setSelectedShowId('show-1'));
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.entries[0]?.ownerName).toBe('Richard Beezley');
    expect(result.current.entries[0]?.handlerName).toBe('Richard Beezley');
    expect(result.current.entries[0]?.handlerId).toBe('p1');
    expect(result.current.entries[0]?.classes[0]?.id).toBe('e1');
    expect(result.current.entries[0]?.classes[0]?.handlerId).toBe('p1');
    expect(result.current.entries[0]?.classes[0]?.trialType).toBe('Agility');
    expect(result.current.entries[1]?.ownerName).toBe('Jane Mailin');
    expect(result.current.entries[1]?.handlerName).toBe('Jane Mailin');
  });

  it('MYK9-824: shows the typed mail-in handler, not the person a stale handler_id names', () => {
    // Exact wizard payload shape from the MYK9-819 rehearsal: a secretary
    // types a handler with no person match, and `entries.handler_id` lands on
    // the SIGNED-IN SECRETARY (the submit_show_entries bug this issue fixes),
    // not the typed handler and not the dog's owner. Entry Management must
    // still print what the paperwork prints — the typed name — never the
    // secretary's, however handler_id resolves server-side.
    const entry = mapSecretaryEntryToEntryManagementEntry({
      id: 'e1',
      show_id: 'show-1',
      handler: 'ZZ Rehearsal Handler Hana',
      handler_id: 'secretary-person-1',
      handler_person: { id: 'secretary-person-1', first_name: 'Test', last_name: 'Secretary' },
      dog: {
        id: 'dog-1',
        name: 'ZZRover',
        call_name: 'ZZRover',
        breed: 'Mixed Breed',
        owner: { id: 'owner-1', first_name: 'ZZ Rehearsal', last_name: 'Owner One' },
      },
      class: null,
      registration: null,
      trial: null,
    } as never);

    expect(entry.handlerName).toBe('ZZ Rehearsal Handler Hana');
    expect(entry.handlerName).not.toBe('Test Secretary');
  });

  it('maps waived entry and enrollment payment state without turning it into payment due', async () => {
    mocks.getEntriesForShow.mockResolvedValue({
      data: [
        {
          id: 'e1',
          show_id: 'show-1',
          payment_status: 'waived',
          entry_fee: 30,
          handler: 'Jane Mailin',
          dog: null,
          class: null,
          registration: {
            id: 'enrollment-1',
            confirmation_number: 'MK9-000123',
            payment_status: 'waived',
            payment_reference: null,
            total_amount: 3000,
            paid_amount: 0,
            refund_amount: null,
            refund_notes: null,
            refunded_at: null,
          },
        },
      ],
      error: null,
    });

    const { result } = renderHook(() => useEntryManagementData());
    await waitFor(() => expect(result.current.isLoadingShows).toBe(false));
    act(() => result.current.setSelectedShowId('show-1'));
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.entries[0]?.paymentStatus).toBe(PaymentStatus.WAIVED);
    expect(result.current.entries[0]?.enrollmentPaymentStatus).toBe(PaymentStatus.WAIVED);
    expect(result.current.entries[0]?.paidAmount).toBe(0);
  });

  it('partial refund keeps the net amount as paid, not $0 (Codex P2)', async () => {
    // stripe-refund-entry marks partial refunds payment_status='refunded';
    // paidAmount must be fee - refund (e.g. $50 - $20 = $30), not zero.
    mocks.getEntriesForShow.mockResolvedValue({
      data: [
        {
          id: 'e1',
          show_id: 'show-1',
          payment_status: 'refunded',
          entry_fee: 50,
          refund_amount: 20,
          dog: null,
          class: null,
          registration: null,
        },
        {
          id: 'e2',
          show_id: 'show-1',
          payment_status: 'refunded',
          entry_fee: 30,
          refund_amount: 30,
          dog: null,
          class: null,
          registration: null,
        },
      ],
      error: null,
    });

    const { result } = renderHook(() => useEntryManagementData());
    await waitFor(() => expect(result.current.isLoadingShows).toBe(false));
    act(() => result.current.setSelectedShowId('show-1'));
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.entries[0]?.paidAmount).toBe(30);
    expect(result.current.entries[1]?.paidAmount).toBe(0);
  });

  it('counts an accepted entry still pending under a paid order as an issue (MYK9-495)', async () => {
    mocks.getEntriesForShow.mockResolvedValue({
      data: [
        {
          id: 'paid-enrollment-entry',
          show_id: 'show-1',
          entry_status: 'confirmed',
          payment_status: 'pending',
          entry_fee: 35,
          dog: null,
          class: null,
          registration: {
            id: 'enrollment-1',
            payment_status: 'paid_by_check',
          },
        },
        {
          id: 'unpaid-entry',
          show_id: 'show-1',
          entry_status: 'confirmed',
          payment_status: 'pending',
          entry_fee: 35,
          dog: null,
          class: null,
          registration: {
            id: 'enrollment-2',
            payment_status: 'pending',
          },
        },
      ],
      error: null,
    });

    const { result } = renderHook(() => useEntryManagementData());
    await waitFor(() => expect(result.current.isLoadingShows).toBe(false));
    act(() => result.current.setSelectedShowId('show-1'));
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    // Both rows owe money: the second's ORDER is pending, and the first's entry
    // row is pending under an order whose `paid` covers a different submission
    // (`enrollments` is one row per show+handler, reused). Neither may be
    // dropped from the secretary's attention list.
    expect(result.current.tabCounts.issues).toBe(2);
  });

  it('does not credit an order-level payment to an entry row still pending (MYK9-495)', async () => {
    mocks.getEntriesForShow.mockResolvedValue({
      data: [
        {
          id: 'paid-enrollment-entry',
          show_id: 'show-1',
          payment_status: 'pending',
          entry_fee: 35,
          dog: null,
          class: null,
          registration: {
            id: 'enrollment-1',
            payment_status: 'paid_by_check',
          },
        },
        {
          id: 'unpaid-entry',
          show_id: 'show-1',
          payment_status: 'pending',
          entry_fee: 40,
          dog: null,
          class: null,
          registration: {
            id: 'enrollment-2',
            payment_status: 'pending',
          },
        },
      ],
      error: null,
    });

    const { result } = renderHook(() => useEntryManagementData());
    await waitFor(() => expect(result.current.isLoadingShows).toBe(false));
    act(() => result.current.setSelectedShowId('show-1'));
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    // `submit_show_entries` stamps entries `paid` for the secretary_paid and
    // group_payment orders that really are settled at order level, so a
    // `pending` entry row under a `paid` order is unreconciled, not collected.
    expect(result.current.entries[0]?.paidAmount).toBe(0);
    expect(result.current.entries[1]?.paidAmount).toBe(0);
    expect(result.current.stats.revenue).toBe(0);
  });

  it('nets entry-level refunds even when the enrollment remains paid', async () => {
    mocks.getEntriesForShow.mockResolvedValue({
      data: [
        {
          id: 'partially-refunded-entry',
          show_id: 'show-1',
          payment_status: 'refunded',
          entry_fee: 50,
          refund_amount: 20,
          dog: null,
          class: null,
          registration: {
            id: 'enrollment-1',
            payment_status: 'paid',
          },
        },
      ],
      error: null,
    });

    const { result } = renderHook(() => useEntryManagementData());
    await waitFor(() => expect(result.current.isLoadingShows).toBe(false));
    act(() => result.current.setSelectedShowId('show-1'));
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.entries[0]?.paidAmount).toBe(30);
    expect(result.current.stats.revenue).toBe(30);
  });

  it('preserves registration id when offline metadata enrichment is unavailable', async () => {
    mocks.getEntriesForShow.mockResolvedValue({
      data: [
        {
          id: 'e1',
          show_id: 'show-1',
          registration_id: 'reg-offline-1',
          dog: null,
          class: null,
          registration: null,
        },
      ],
      error: null,
    });

    const { result } = renderHook(() => useEntryManagementData());
    await waitFor(() => expect(result.current.isLoadingShows).toBe(false));
    act(() => result.current.setSelectedShowId('show-1'));
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.entries[0]?.registrationId).toBe('reg-offline-1');
  });

  it('clears entries when selectedShowId is reset to empty', async () => {
    mocks.getEntriesForShow.mockResolvedValue({
      data: [{ id: 'e1', show_id: 'show-1', class: null, dog: null, registration: null }],
      error: null,
    });
    const { result } = renderHook(() => useEntryManagementData());
    await waitFor(() => expect(result.current.isLoadingShows).toBe(false));

    act(() => result.current.setSelectedShowId('show-1'));
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    act(() => result.current.setSelectedShowId(''));
    expect(result.current.entries).toEqual([]);
  });
});
