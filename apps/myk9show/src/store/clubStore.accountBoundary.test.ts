/**
 * MYK9-2168: the clubs store's in-memory list, freshness and in-flight sync
 * follow the signed-in account. An account change empties the list at once, a
 * read or sync started for the previous account publishes nothing, and "fresh"
 * for one account never lets the next skip its own refresh.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const replication = vi.hoisted(() => ({
  getAllClubs: vi.fn(),
  sync: vi.fn(),
  subscribe: vi.fn(),
  requestFullSync: vi.fn(),
  createClub: vi.fn(),
  updateClub: vi.fn(),
}));

vi.mock('@/services/replication', () => ({ replicatedClubsTable: replication }));
vi.mock('@/services/LoggingService', () => ({ logger: { warn: vi.fn(), error: vi.fn() } }));

import { handleClubAccountChange, resetClubReadinessForTests, useClubStore } from './clubStore';

const club = (id: string) => ({ id, name: `Club ${id}`, email: '', phone: '' });

/** A promise the test settles by hand. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(r => {
    resolve = r;
  });
  return { promise, resolve };
}

const clubIds = () => useClubStore.getState().clubs.map(c => c.id);

describe('clubStore account boundary (MYK9-2168)', () => {
  let rows: ReturnType<typeof club>[];

  beforeEach(() => {
    vi.clearAllMocks();
    Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: true });
    rows = [];
    replication.getAllClubs.mockImplementation(async () => rows);
    replication.sync.mockResolvedValue({ success: true });
    useClubStore.setState({ clubs: [], isLoading: false, error: null, clubReadiness: 'loading' });
    resetClubReadinessForTests('account-a'); // auth has named A
  });

  it("empties the list synchronously when the account changes, before any render shows A's clubs to B", async () => {
    rows = [club('pending-a')];
    await useClubStore.getState().ensureClubsReady();
    expect(clubIds()).toEqual(['pending-a']);

    rows = [];
    handleClubAccountChange('account-b');
    expect(clubIds()).toEqual([]);
    expect(useClubStore.getState().clubReadiness).toBe('loading');
  });

  it('drops a read that started for A and finished after B signed in', async () => {
    const slowRead = deferred<ReturnType<typeof club>[]>();
    replication.getAllClubs.mockReturnValueOnce(slowRead.promise);
    const loading = useClubStore.getState().loadClubs();

    replication.getAllClubs.mockImplementation(async () => [club('only-b')]);
    handleClubAccountChange('account-b');
    slowRead.resolve([club('pending-a')]);
    await loading;
    await vi.waitFor(() => expect(clubIds()).toEqual(['only-b']));
  });

  it('a change notice re-reads for the current account instead of publishing the rows it carries', async () => {
    const unsubscribe = vi.fn();
    replication.subscribe.mockReturnValue(unsubscribe);
    useClubStore.getState().subscribeToChanges();
    const onChange = replication.subscribe.mock.calls[0]![0] as (rows: unknown[]) => void;

    replication.getAllClubs.mockClear();
    onChange([club('pending-a')]);
    await vi.waitFor(() => expect(replication.getAllClubs).toHaveBeenCalledWith('account-a'));
    expect(clubIds()).toEqual([]);
  });

  it('fresh for A does not let B skip its own refresh', async () => {
    await useClubStore.getState().ensureClubsReady();
    await useClubStore.getState().ensureClubsReady();
    expect(replication.sync).toHaveBeenCalledTimes(1);

    handleClubAccountChange('account-b');
    await vi.waitFor(() => expect(replication.sync).toHaveBeenCalledTimes(2));
  });

  it("A's in-flight sync does not mark B fresh, and B's caller waits for B's own refresh", async () => {
    const syncA = deferred<{ success: boolean }>();
    replication.sync.mockReturnValueOnce(syncA.promise);
    const callerA = useClubStore.getState().ensureClubsReady();
    await vi.waitFor(() => expect(replication.sync).toHaveBeenCalledTimes(1));

    rows = [club('only-b')];
    handleClubAccountChange('account-b');
    syncA.resolve({ success: true });

    const result = await callerA;
    expect(result.status).toBe('fresh');
    expect(result.clubs.map(c => c.id)).toEqual(['only-b']);
    expect(replication.sync).toHaveBeenCalledTimes(2);
  });

  it('a token refresh for the same account changes nothing', async () => {
    rows = [club('mine')];
    await useClubStore.getState().ensureClubsReady();
    handleClubAccountChange('account-a');
    expect(clubIds()).toEqual(['mine']);
    expect(useClubStore.getState().clubReadiness).toBe('fresh');
  });

  it('signing out settles readiness locally and starts no sync', async () => {
    await useClubStore.getState().ensureClubsReady();
    replication.sync.mockClear();

    handleClubAccountChange(null);
    expect(clubIds()).toEqual([]);
    expect(useClubStore.getState().clubReadiness).toBe('unavailable');
    const result = await useClubStore.getState().ensureClubsReady({ force: true });
    expect(result.status).toBe('unavailable');
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(replication.sync).not.toHaveBeenCalled();
  });

  it("reads the store's own account, whatever the replica's ambient account is", async () => {
    await useClubStore.getState().loadClubs();
    expect(replication.getAllClubs).toHaveBeenLastCalledWith('account-a');
    handleClubAccountChange('account-b');
    await vi.waitFor(() => expect(replication.getAllClubs).toHaveBeenLastCalledWith('account-b'));
  });

  it('a signed-out viewer is shown no clubs, even with rows in the replica', async () => {
    rows = [club('left-behind')];
    handleClubAccountChange(null);
    await useClubStore.getState().loadClubs();
    expect(clubIds()).toEqual([]);
    const result = await useClubStore.getState().ensureClubsReady();
    expect(result).toEqual({ status: 'unavailable', clubs: [] });
  });

  it('a read begun at boot, before auth names anyone, publishes nothing once auth names someone else', async () => {
    const { supabase } = await import('@/services/database/supabaseClient');
    resetClubReadinessForTests(); // no notification yet
    vi.mocked(supabase.auth.getSession).mockResolvedValueOnce({
      data: { session: { user: { id: 'account-a' } } },
      error: null,
    } as never);
    const slowRead = deferred<ReturnType<typeof club>[]>();
    replication.getAllClubs.mockReturnValueOnce(slowRead.promise);
    const loading = useClubStore.getState().loadClubs();
    await vi.waitFor(() => expect(replication.getAllClubs).toHaveBeenCalledWith('account-a'));

    replication.getAllClubs.mockImplementation(async () => [club('only-b')]);
    handleClubAccountChange('account-b'); // the first notification
    slowRead.resolve([club('pending-a')]);
    await loading;
    await vi.waitFor(() => expect(clubIds()).toEqual(['only-b']));
  });

  it('asks the replica for a full download on every account change, a returning account included', () => {
    handleClubAccountChange('account-b');
    handleClubAccountChange('account-a');
    expect(replication.requestFullSync).toHaveBeenCalledTimes(2);
  });

  it('every sign-in asks for a full download, the first notification of a page load included', () => {
    resetClubReadinessForTests();
    handleClubAccountChange('account-a');
    expect(replication.requestFullSync).toHaveBeenCalledTimes(1);

    handleClubAccountChange(null);
    expect(replication.requestFullSync).toHaveBeenCalledTimes(1);

    handleClubAccountChange('account-a'); // the same account coming back
    expect(replication.requestFullSync).toHaveBeenCalledTimes(2);
  });

  it('a failed read after a fresh refresh is not fresh: the next caller refreshes again', async () => {
    rows = [club('mine')];
    expect((await useClubStore.getState().ensureClubsReady()).status).toBe('fresh');
    expect(replication.sync).toHaveBeenCalledTimes(1);

    replication.getAllClubs.mockRejectedValueOnce(new Error('IndexedDB read failed'));
    const afterFailure = await useClubStore.getState().ensureClubsReady();
    expect(replication.sync).toHaveBeenCalledTimes(2);
    expect(afterFailure.status).toBe('fresh');
    expect(clubIds()).toEqual(['mine']);
  });

  it('a good download followed by a failed local read is not fresh', async () => {
    replication.getAllClubs
      .mockResolvedValueOnce([]) // the read before the refresh
      .mockRejectedValueOnce(new Error('IndexedDB read failed'));
    const result = await useClubStore.getState().ensureClubsReady();
    expect(result.status).toBe('unavailable');

    replication.getAllClubs.mockImplementation(async () => [club('mine')]);
    const retry = await useClubStore.getState().ensureClubsReady();
    expect(replication.sync).toHaveBeenCalledTimes(2);
    expect(retry.status).toBe('fresh');
  });
});
