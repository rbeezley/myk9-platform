/**
 * MYK9-802: the Message Center's Show messages tab must reach the shows an
 * exhibitor has entries for TODAY on a fresh, cold context — not only after
 * they happen to visit `/at-show`, which is the only place the previous
 * single-source (`useShowDayData`, offline-replica-only) subscription got
 * populated in time.
 */
import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAnnouncementSubscription } from '../useAnnouncementSubscription';

const {
  mockSubscribe,
  mockUnsubscribe,
  mockUseShowDayData,
  mockUseAccountTodayEntries,
  mockAuth,
  mockShowState,
  mockRingside,
} = vi.hoisted(() => ({
  mockSubscribe: vi.fn(),
  mockUnsubscribe: vi.fn(),
  mockUseShowDayData: vi.fn(() => ({ activeShows: [] as { showId: string }[] })),
  mockUseAccountTodayEntries: vi.fn(() => ({ data: [] as { showId: string }[] })),
  mockAuth: {
    user: null as { id: string } | null,
    userWithRoles: null as { databaseUserId: string; roles?: string[] } | null,
  },
  mockShowState: { selectedShowId: null as string | null },
  mockRingside: { showId: null as string | null },
}));

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({ user: mockAuth.user, userWithRoles: mockAuth.userWithRoles }),
}));
vi.mock('@/hooks/queries/useShowDayData', () => ({ useShowDayData: mockUseShowDayData }));
vi.mock('@/features/show-today/accountTodayEntries', () => ({
  useAccountTodayEntries: mockUseAccountTodayEntries,
}));
vi.mock('@/store/showStore', () => ({
  useShowStore: (selector: (state: Record<string, unknown>) => unknown) => selector(mockShowState),
}));
vi.mock('@/store/announcementStore', () => ({
  useAnnouncementStore: (selector: (state: Record<string, unknown>) => unknown) =>
    selector({
      subscribe: mockSubscribe,
      unsubscribe: mockUnsubscribe,
      ringsideShowId: mockRingside.showId,
    }),
}));

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.user = { id: 'auth-1' };
  mockAuth.userWithRoles = { databaseUserId: 'user-1', roles: ['exhibitor'] };
  mockUseShowDayData.mockReturnValue({ activeShows: [] });
  mockUseAccountTodayEntries.mockReturnValue({ data: [] });
  mockShowState.selectedShowId = null;
  mockRingside.showId = null;
});

afterEach(() => {
  vi.clearAllMocks();
});

describe('useAnnouncementSubscription', () => {
  it('subscribes to a show useShowDayData already knows about, as before', () => {
    mockUseShowDayData.mockReturnValue({ activeShows: [{ showId: 'show-replica' }] });

    renderHook(() => useAnnouncementSubscription());

    expect(mockSubscribe).toHaveBeenCalledWith(['show-replica'], expect.anything());
  });

  // The cold-replica case MYK9-802 reports: the offline replica has not
  // synced entries/classes/trials/shows yet, so useShowDayData reports no
  // shows today, while the account-scoped RPC the My Shows banner reads
  // already knows the exhibitor has an entry today.
  it('subscribes to a show only useAccountTodayEntries knows about (cold replica)', () => {
    mockUseShowDayData.mockReturnValue({ activeShows: [] });
    mockUseAccountTodayEntries.mockReturnValue({ data: [{ showId: 'show-rpc' }] });

    renderHook(() => useAnnouncementSubscription());

    expect(mockSubscribe).toHaveBeenCalledWith(['show-rpc'], expect.anything());
  });

  it('unions both sources without duplicates when they agree on a show', () => {
    mockUseShowDayData.mockReturnValue({ activeShows: [{ showId: 'show-both' }] });
    mockUseAccountTodayEntries.mockReturnValue({
      data: [{ showId: 'show-both' }, { showId: 'show-rpc-only' }],
    });

    renderHook(() => useAnnouncementSubscription());

    expect(mockSubscribe).toHaveBeenCalledTimes(1);
    const [showIds] = mockSubscribe.mock.calls[0];
    expect(new Set(showIds)).toEqual(new Set(['show-both', 'show-rpc-only']));
  });

  it('retains the replica show when the account-today RPC later returns another show', () => {
    mockUseShowDayData.mockReturnValue({ activeShows: [{ showId: 'show-a' }] });
    mockUseAccountTodayEntries.mockReturnValue({ data: [] });

    const { rerender } = renderHook(() => useAnnouncementSubscription());
    mockUseAccountTodayEntries.mockReturnValue({ data: [{ showId: 'show-b' }] });
    rerender();

    expect(mockSubscribe).toHaveBeenLastCalledWith(['show-a', 'show-b'], expect.anything());
  });

  it('keeps the selected official show when the account-today RPC updates', () => {
    mockShowState.selectedShowId = 'show-c';
    mockUseAccountTodayEntries.mockReturnValue({ data: [{ showId: 'show-b' }] });

    const { rerender } = renderHook(() => useAnnouncementSubscription());
    mockUseAccountTodayEntries.mockReturnValue({ data: [{ showId: 'show-d' }] });
    rerender();

    expect(mockSubscribe).toHaveBeenLastCalledWith(['show-c', 'show-d'], expect.anything());
  });

  it('does not resubscribe when the sorted union is unchanged', () => {
    mockUseShowDayData.mockReturnValue({ activeShows: [{ showId: 'show-a' }] });
    mockUseAccountTodayEntries.mockReturnValue({ data: [{ showId: 'show-b' }] });

    const { rerender } = renderHook(() => useAnnouncementSubscription());
    mockUseAccountTodayEntries.mockReturnValue({
      data: [{ showId: 'show-b' }, { showId: 'show-a' }],
    });
    rerender();

    expect(mockSubscribe).toHaveBeenCalledTimes(1);
  });

  it('unsubscribes and never subscribes when signed out', () => {
    mockAuth.userWithRoles = null;
    mockUseAccountTodayEntries.mockReturnValue({ data: [{ showId: 'show-rpc' }] });

    renderHook(() => useAnnouncementSubscription());

    expect(mockSubscribe).not.toHaveBeenCalled();
    expect(mockUnsubscribe).toHaveBeenCalled();
  });

  // MYK9-3191: a judge or steward with no entries and no selected show used to get subscribe([]),
  // which cleared the show the ringside surface had just subscribed.
  it('keeps the admitted ringside show for an official with no entries and no selected show', () => {
    mockRingside.showId = 'show-ringside';

    renderHook(() => useAnnouncementSubscription());

    expect(mockSubscribe).toHaveBeenCalledWith(['show-ringside'], expect.anything());
    expect(mockSubscribe).not.toHaveBeenCalledWith([], expect.anything());
  });

  it('unions the ringside show with the exhibitor shows', () => {
    mockRingside.showId = 'show-ringside';
    mockUseAccountTodayEntries.mockReturnValue({ data: [{ showId: 'show-b' }] });

    renderHook(() => useAnnouncementSubscription());

    expect(mockSubscribe).toHaveBeenLastCalledWith(['show-b', 'show-ringside'], expect.anything());
  });

  it('keeps the ringside show for a passcode session that has no roles', () => {
    mockAuth.userWithRoles = null;
    mockRingside.showId = 'show-ringside';

    renderHook(() => useAnnouncementSubscription());

    expect(mockSubscribe).toHaveBeenCalledWith(['show-ringside'], expect.anything());
  });

  it('subscribes to no show when the gate admitted none, whoever the route is on', () => {
    mockAuth.userWithRoles = null;

    renderHook(() => useAnnouncementSubscription());

    expect(mockSubscribe).not.toHaveBeenCalled();
    expect(mockUnsubscribe).toHaveBeenCalled();
  });

  it('does not tear down or re-subscribe when the ringside show toggles for an already-subscribed show', () => {
    mockUseAccountTodayEntries.mockReturnValue({ data: [{ showId: 'show-1' }] });

    const { rerender } = renderHook(() => useAnnouncementSubscription());
    mockRingside.showId = 'show-1';
    rerender();
    mockRingside.showId = null;
    rerender();

    expect(mockSubscribe).toHaveBeenCalledTimes(1);
    expect(mockUnsubscribe).not.toHaveBeenCalled();
  });

  // MYK9-3339: auth hands out new objects for the same account.
  it('does not subscribe again when only the identity of the user object changes', () => {
    mockUseAccountTodayEntries.mockReturnValue({ data: [{ showId: 'show-1' }] });

    const { rerender } = renderHook(() => useAnnouncementSubscription());
    mockAuth.userWithRoles = { databaseUserId: 'user-1', roles: ['exhibitor'] };
    rerender();

    expect(mockSubscribe).toHaveBeenCalledTimes(1);
  });

  it('passes the new account to the store when the account changes', () => {
    const { rerender } = renderHook(() => useAnnouncementSubscription());
    mockAuth.user = { id: 'auth-2' };
    rerender();

    expect(mockSubscribe).toHaveBeenLastCalledWith([], {
      userId: 'auth-2',
      access: 'exhibitor',
    });
  });

  it('unsubscribes on unmount', () => {
    const { unmount } = renderHook(() => useAnnouncementSubscription());
    mockUnsubscribe.mockClear();
    unmount();

    expect(mockUnsubscribe).toHaveBeenCalled();
  });
});
