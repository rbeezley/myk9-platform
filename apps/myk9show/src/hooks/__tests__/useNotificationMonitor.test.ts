import { act, renderHook } from '@testing-library/react';
import { vi } from 'vitest';
import { resetShowNudgeGate, setShowNudgeRandom } from '@/features/show-live-sync/showNudgeGate';
import {
  subscribeToShowChanges,
  type ShowChangeListener,
} from '@/features/show-live-sync/showChangeSignal';
import {
  buildCheckInReminderPayload,
  buildClassStartingPayload,
  buildResultsPostedPayload,
  buildYourTurnPayload,
} from '@myk9/notifications';
import { useNotificationMonitor } from '../useNotificationMonitor';
import { classRow, entry, type NotificationSnapshot } from './notificationMonitorFixtures';

const {
  mockDeliver,
  mockPreferences,
  mockUseShowDayData,
  mockUseQueryResult,
  mockRefetch,
  mockUnsubscribe,
  mockAuth,
} = vi.hoisted(() => {
  const mockDeliver = vi.fn();
  const mockPreferences = {
    enabled: true,
    leadDogs: 3,
    soundEnabled: true,
    voiceEnabled: false,
    vibrationEnabled: true,
    pushEnabled: false,
  };
  const mockUseShowDayData = vi.fn(() => ({ activeShows: [{ showId: 'show-1' }] }));
  const mockRefetch = vi.fn();
  const mockUseQueryResult = vi.fn(() => ({
    data: null as NotificationSnapshot | null,
    refetch: mockRefetch,
  }));
  return {
    mockDeliver,
    mockPreferences,
    mockUseShowDayData,
    mockUseQueryResult,
    mockRefetch,
    mockUnsubscribe: vi.fn(),
    mockAuth: { userId: 'auth-user-1' },
  };
});

let showChangeHandler: ShowChangeListener | undefined;

vi.mock('@/features/show-live-sync/showChangeSignal', () => ({
  subscribeToShowChanges: vi.fn(),
}));
vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: vi.fn(),
    functions: { invoke: vi.fn() },
  },
}));
vi.mock('@/hooks/useNotificationDelivery', () => ({
  useNotificationDelivery: () => ({ deliver: mockDeliver }),
}));
vi.mock('@/store/notificationStore', () => ({
  useNotificationStore: (selector: (state: Record<string, unknown>) => unknown) =>
    selector({ preferences: mockPreferences }),
}));
vi.mock('@/hooks/queries/useShowDayData', () => ({ useShowDayData: mockUseShowDayData }));
vi.mock('@/store/showStore', () => ({
  useShowStore: (selector: (state: Record<string, unknown>) => unknown) =>
    selector({ selectedShowId: null }),
}));
vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({
    userWithRoles: { databaseUserId: 'user-1', id: mockAuth.userId },
    user: { id: mockAuth.userId },
  }),
}));
vi.mock('@/hooks/queries/useDogsDatabase', () => ({
  useDogsByOwnerQuery: () => ({ data: [{ id: 'dog-1' }] }),
}));
vi.mock('@tanstack/react-query', async () => ({
  ...(await vi.importActual('@tanstack/react-query')),
  useQuery: () => mockUseQueryResult(),
  useQueryClient: () => ({
    setQueryData: vi.fn(),
    fetchQuery: (options: { queryFn: () => Promise<boolean> }) => options.queryFn(),
  }),
}));
const { mockSelfCheckin } = vi.hoisted(() => ({ mockSelfCheckin: vi.fn() }));
vi.mock('@/hooks/queries/selfCheckinBatch', () => ({
  createSelfCheckinBatchLoader: () => mockSelfCheckin,
}));
vi.mock('@myk9/notifications', () => ({
  buildYourTurnPayload: vi.fn(() => ({ id: '1', type: 'your_turn' })),
  buildClassStartingPayload: vi.fn(() => ({ id: '2', type: 'class_starting' })),
  buildCheckInReminderPayload: vi.fn(() => ({ id: '3', type: 'check_in_reminder' })),
  buildResultsPostedPayload: vi.fn(() => ({ id: '4', type: 'results_posted' })),
}));
// The favorites query would otherwise read the snapshot `useQuery` mock above.
vi.mock('@/features/at-show/dogFavoritesSync', () => ({
  useFavoriteArmbandsByShow: () => new Map<string, ReadonlySet<number>>(),
}));
// The channel-status hook has its own tests; here it would add a second subscriber.
vi.mock('@/hooks/useShowChannelsLive', () => ({ useShowChannelsLive: () => false }));
vi.mock('@/utils/conflictDetection', () => ({
  STORED_CLASS_IN_PROGRESS: 'in_progress',
  detectConflicts: vi.fn(() => []),
}));
const { mockReadClaims } = vi.hoisted(() => ({ mockReadClaims: vi.fn() }));
// The server's claim state per own entry (MYK9-1969); empty = no answer, the class flag decides.
vi.mock('@/hooks/queries/useMyEntryQueuePlaces', () => ({ readOwnClaimStates: mockReadClaims }));

/** The first snapshot after mount is a silent baseline (MYK9-735); alerts need a change after it. */
function mountWithBaseline(snapshot: NotificationSnapshot) {
  mockUseQueryResult.mockReturnValue({ data: snapshot, refetch: mockRefetch });
  return renderHook(() => useNotificationMonitor());
}

async function emitShowChange() {
  await act(async () => {
    showChangeHandler?.({ table: 'entries' });
    vi.advanceTimersByTime(400);
    for (let tick = 0; tick < 6; tick += 1) await Promise.resolve();
  });
}

describe('useNotificationMonitor', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // MYK9-3334: the monitor waits out this device's spread; these timings assume none.
    resetShowNudgeGate();
    setShowNudgeRandom(() => 0);
    vi.clearAllMocks();
    mockSelfCheckin.mockResolvedValue(true);
    mockReadClaims.mockResolvedValue(new Map());
    mockPreferences.enabled = true;
    mockAuth.userId = 'auth-user-1';
    mockUseShowDayData.mockReturnValue({ activeShows: [{ showId: 'show-1' }] });
    mockUseQueryResult.mockReturnValue({ data: null, refetch: mockRefetch });
    mockRefetch.mockResolvedValue({ data: null });
    showChangeHandler = undefined;
    vi.mocked(subscribeToShowChanges).mockImplementation((_showId, handler) => {
      showChangeHandler = handler;
      return mockUnsubscribe;
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('subscribes per show and cleans up without row-payload channels', () => {
    const { unmount } = renderHook(() => useNotificationMonitor());
    expect(subscribeToShowChanges).toHaveBeenCalledWith('show-1', expect.any(Function));
    unmount();
    expect(mockUnsubscribe).toHaveBeenCalledOnce();
  });

  it('does not subscribe when disabled or there are no shows', () => {
    mockPreferences.enabled = false;
    renderHook(() => useNotificationMonitor());
    mockPreferences.enabled = true;
    mockUseShowDayData.mockReturnValueOnce({ activeShows: [] });
    renderHook(() => useNotificationMonitor());
    expect(subscribeToShowChanges).not.toHaveBeenCalled();
  });

  it('refetches authoritative state before delivering class and check-in alerts', async () => {
    mockRefetch.mockResolvedValue({
      data: {
        classes: [classRow({ status: 'in_progress' })],
        entries: [entry({ check_in_status: 'no-status' })],
      },
    });
    mountWithBaseline({
      classes: [classRow()],
      entries: [entry({ check_in_status: 'no-status' })],
    });

    await emitShowChange();

    expect(mockRefetch).toHaveBeenCalledOnce();
    expect(buildClassStartingPayload).toHaveBeenCalledWith({
      className: 'Container Novice A',
    });
    expect(buildCheckInReminderPayload).toHaveBeenCalledWith({
      dogName: 'Ditto',
      className: 'Container Novice A',
    });
    expect(mockDeliver).toHaveBeenCalledWith(expect.objectContaining({ type: 'class_starting' }));
  });

  it('recomputes dogs ahead from the refreshed in-ring snapshot', async () => {
    mockRefetch.mockResolvedValue({
      data: {
        classes: [classRow({ status: 'in_progress' })],
        entries: [
          entry({
            id: 'in-ring-entry',
            dog_id: 'other-dog',
            check_in_status: 'in-ring',
            dog_call_name: 'Scout',
          }),
          entry(),
        ],
      },
    });
    mountWithBaseline({ classes: [classRow({ status: 'in_progress' })], entries: [entry()] });

    await emitShowChange();

    // Scout is in the ring and is NOT part of the waiting queue (shared
    // run-queue INTENT), so Ditto is at its head: 0 dogs ahead. The push used to
    // say 1 — distance from the in-ring dog — contradicting the entry-list pill.
    expect(buildYourTurnPayload).toHaveBeenCalledWith(
      expect.objectContaining({ dogName: 'Ditto', className: 'Container Novice A', dogsAhead: 0 })
    );
    expect(mockDeliver).toHaveBeenCalledWith(expect.objectContaining({ type: 'your_turn' }));
  });

  it('counts dogs ahead by run order, skipping a withdrawn dog (MYK9-1941)', async () => {
    // Armband order would put the withdrawn dog (2) and the owned dog (10) first.
    // The hand-set run order is 50, 40, then the owned dog, so two dogs run ahead.
    mockRefetch.mockResolvedValue({
      data: {
        classes: [classRow({ status: 'in_progress' })],
        entries: [
          entry({ id: 'ring', dog_id: 'ring-dog', armband: '1', check_in_status: 'in-ring' }),
          entry({
            id: 'withdrawn',
            dog_id: 'w-dog',
            armband: '2',
            run_order: 1,
            entry_status: 'withdrawn',
          }),
          entry({ id: 'first', dog_id: 'f-dog', armband: '50', run_order: 1 }),
          entry({ id: 'second', dog_id: 's-dog', armband: '40', run_order: 2 }),
          entry({ armband: '10', run_order: 3 }),
        ],
      },
    });
    mountWithBaseline({ classes: [classRow({ status: 'in_progress' })], entries: [entry()] });

    await emitShowChange();

    expect(buildYourTurnPayload).toHaveBeenCalledWith(
      expect.objectContaining({ dogName: 'Ditto', dogsAhead: 2 })
    );
  });

  it('does not count a Pending dog between two running dogs as a dog ahead (MYK9-2412)', async () => {
    mockRefetch.mockResolvedValue({
      data: {
        classes: [classRow({ status: 'in_progress' })],
        entries: [
          entry({ id: 'ring', dog_id: 'ring-dog', armband: '1', check_in_status: 'in-ring' }),
          entry({ id: 'first', dog_id: 'f-dog', armband: '50', run_order: 1 }),
          entry({
            id: 'pending',
            dog_id: 'p-dog',
            armband: '45',
            run_order: 2,
            entry_status: 'submitted',
          }),
          entry({ id: 'second', dog_id: 's-dog', armband: '40', run_order: 3 }),
          entry({ armband: '10', run_order: 4 }),
        ],
      },
    });
    mountWithBaseline({ classes: [classRow({ status: 'in_progress' })], entries: [entry()] });

    await emitShowChange();

    expect(buildYourTurnPayload).toHaveBeenCalledWith(
      expect.objectContaining({ dogName: 'Ditto', dogsAhead: 2 })
    );
  });

  it('sends no place-based alert for an entry with no run order, as Ringside shows none (MYK9-1941)', async () => {
    mockRefetch.mockResolvedValue({
      data: {
        classes: [classRow({ status: 'in_progress' })],
        entries: [
          entry({ id: 'ring', dog_id: 'ring-dog', armband: '1', check_in_status: 'in-ring' }),
          entry({ run_order: null }),
        ],
      },
    });
    mountWithBaseline({ classes: [classRow({ status: 'in_progress' })], entries: [entry()] });

    await emitShowChange();

    expect(buildYourTurnPayload).not.toHaveBeenCalled();
    expect(mockDeliver).not.toHaveBeenCalled();
  });

  it.each([
    ['a paper class flag', { scores_on_paper: true }, new Map()],
    ['a server paper claim', {}, new Map([['owned-entry', 'paper']])],
    ['a server stale claim', {}, new Map([['owned-entry', 'stale']])],
  ])(
    'sends no "You\'re up!" or "N dogs away" for %s (MYK9-1970)',
    async (_label, classFlags, claims) => {
      mockReadClaims.mockResolvedValue(claims);
      mockRefetch.mockResolvedValue({
        data: {
          classes: [classRow({ status: 'in_progress', ...classFlags })],
          entries: [
            entry({ id: 'ring', dog_id: 'ring-dog', armband: '1', check_in_status: 'in-ring' }),
            entry(),
          ],
        },
      });
      mountWithBaseline({ classes: [classRow({ status: 'in_progress' })], entries: [entry()] });

      await emitShowChange();

      expect(buildYourTurnPayload).not.toHaveBeenCalled();
      expect(mockDeliver).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'your_turn' }));
    }
  );

  it('sends no alert for a class that follows a show set to paper, when no claim can be read (MYK9-1970)', async () => {
    mockReadClaims.mockResolvedValue(new Map());
    mockRefetch.mockResolvedValue({
      data: {
        classes: [
          classRow({
            status: 'in_progress',
            scores_on_paper: null,
            trial: { show_id: 'show-1', show: { uses_device_scoring: false } },
          }),
        ],
        entries: [
          entry({ id: 'ring', dog_id: 'ring-dog', armband: '1', check_in_status: 'in-ring' }),
          entry(),
        ],
      },
    });
    mountWithBaseline({ classes: [classRow({ status: 'in_progress' })], entries: [entry()] });

    await emitShowChange();

    expect(buildYourTurnPayload).not.toHaveBeenCalled();
  });

  it('still alerts for a phone-scored show when the claim cannot be read (a favorite dog)', async () => {
    mockReadClaims.mockResolvedValue(new Map());
    mockRefetch.mockResolvedValue({
      data: {
        classes: [
          classRow({
            status: 'in_progress',
            scores_on_paper: null,
            trial: { show_id: 'show-1', show: { uses_device_scoring: true } },
          }),
        ],
        entries: [
          entry({ id: 'ring', dog_id: 'ring-dog', armband: '1', check_in_status: 'in-ring' }),
          entry(),
        ],
      },
    });
    mountWithBaseline({ classes: [classRow({ status: 'in_progress' })], entries: [entry()] });

    await emitShowChange();

    expect(mockDeliver).toHaveBeenCalledWith(expect.objectContaining({ type: 'your_turn' }));
  });

  it('still alerts when the server says the place is live (MYK9-1970)', async () => {
    mockReadClaims.mockResolvedValue(new Map([['owned-entry', 'live']]));
    mockRefetch.mockResolvedValue({
      data: {
        classes: [classRow({ status: 'in_progress' })],
        entries: [
          entry({ id: 'ring', dog_id: 'ring-dog', armband: '1', check_in_status: 'in-ring' }),
          entry(),
        ],
      },
    });
    mountWithBaseline({ classes: [classRow({ status: 'in_progress' })], entries: [entry()] });

    await emitShowChange();

    expect(mockReadClaims).toHaveBeenCalledWith(['owned-entry']);
    expect(mockDeliver).toHaveBeenCalledWith(expect.objectContaining({ type: 'your_turn' }));
  });

  it('does not repeat dogs-ahead alerts while the same entry remains in-ring', async () => {
    mockRefetch.mockResolvedValue({
      data: {
        classes: [classRow({ status: 'in_progress' })],
        entries: [
          entry({
            id: 'in-ring-entry',
            dog_id: 'other-dog',
            check_in_status: 'in-ring',
            dog_call_name: 'Scout',
          }),
          entry(),
        ],
      },
    });
    mountWithBaseline({ classes: [classRow({ status: 'in_progress' })], entries: [entry()] });

    await emitShowChange();
    expect(buildYourTurnPayload).toHaveBeenCalledOnce();

    act(() => vi.advanceTimersByTime(60_001));
    await emitShowChange();

    expect(buildYourTurnPayload).toHaveBeenCalledOnce();
  });

  describe('where an alert opens (MYK9-2134)', () => {
    const trial = (date: string) => ({
      show_id: 'show-1',
      date,
      timezone: 'America/Los_Angeles',
      show: { uses_device_scoring: true },
    });

    async function classStartedOn(date: string) {
      mockRefetch.mockResolvedValue({
        data: {
          classes: [classRow({ status: 'in_progress', trial: trial(date) })],
          entries: [entry({ check_in_status: 'no-status' })],
        },
      });
      mountWithBaseline({ classes: [classRow({ trial: trial(date) })], entries: [entry()] });
      await emitShowChange();
    }

    it.each([
      ['class_starting', 'class_starting'],
      ['check_in_reminder', 'check_in_reminder'],
    ])('sends %s to Ringside on the trial day, in the trial zone', async type => {
      // 03:00 UTC on 2026-06-20 is still June 19 evening in Los Angeles.
      vi.setSystemTime(new Date('2026-06-20T03:00:00Z'));
      await classStartedOn('2026-06-19');
      expect(mockDeliver).toHaveBeenCalledWith(
        expect.objectContaining({ type, actionUrl: '/at-show/show-1' })
      );
    });

    it('sends the alert to My Shows when the trial day is not today', async () => {
      vi.setSystemTime(new Date('2026-06-18T20:00:00Z'));
      await classStartedOn('2026-06-19');
      expect(mockDeliver).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'class_starting', actionUrl: '/exhibitor/entries' })
      );
    });

    it('sends your_turn to Ringside on the trial day', async () => {
      vi.setSystemTime(new Date('2026-06-19T20:00:00Z'));
      mockRefetch.mockResolvedValue({
        data: {
          classes: [classRow({ status: 'in_progress', trial: trial('2026-06-19') })],
          entries: [
            entry({ id: 'ring', dog_id: 'ring-dog', armband: '1', check_in_status: 'in-ring' }),
            entry(),
          ],
        },
      });
      mountWithBaseline({
        classes: [classRow({ status: 'in_progress', trial: trial('2026-06-19') })],
        entries: [entry()],
      });
      await emitShowChange();
      expect(mockDeliver).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'your_turn', actionUrl: '/at-show/show-1' })
      );
    });

    it('keeps a non-qualified result private: a released class opens My Shows, never the result', async () => {
      vi.setSystemTime(new Date('2026-06-20T20:00:00Z'));
      mockRefetch.mockResolvedValue({
        data: {
          classes: [
            classRow({
              status: 'completed',
              is_scoring_finalized: true,
              results_released_at: '2026-06-19T16:00:00.000Z',
              trial: trial('2026-06-19'),
            }),
          ],
          entries: [entry({ is_scored: true, result_status: 'nq' })],
        },
      });
      mountWithBaseline({
        classes: [classRow({ trial: trial('2026-06-19') })],
        entries: [entry()],
      });
      await emitShowChange();
      expect(mockDeliver).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'results_posted', actionUrl: '/exhibitor/entries' })
      );
    });
  });

  it('builds a released qualified result URL from the refreshed snapshot', async () => {
    mockRefetch.mockResolvedValue({
      data: {
        classes: [
          classRow({
            status: 'completed',
            is_scoring_finalized: true,
            results_released_at: '2026-06-19T16:00:00.000Z',
          }),
        ],
        entries: [entry({ is_scored: true, result_status: 'qualified' })],
      },
    });
    mountWithBaseline({ classes: [classRow({ status: 'completed' })], entries: [entry()] });

    await emitShowChange();

    expect(buildResultsPostedPayload).toHaveBeenCalled();
    expect(mockDeliver).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'results_posted',
        actionUrl: '/exhibitor/entries?resultEntryId=owned-entry',
      })
    );
  });

  it('coalesces a burst and runs at most one trailing refetch while in flight', async () => {
    let resolveFirst: ((value: { data: null }) => void) | undefined;
    mockRefetch
      .mockImplementationOnce(() => new Promise(resolve => (resolveFirst = resolve)))
      .mockResolvedValue({ data: null });
    renderHook(() => useNotificationMonitor());

    await act(async () => {
      showChangeHandler?.({ table: 'entries' });
      showChangeHandler?.({ table: 'entries' });
      showChangeHandler?.({ table: 'entries' });
      vi.advanceTimersByTime(400);
      await Promise.resolve();
    });
    expect(mockRefetch).toHaveBeenCalledOnce();

    await act(async () => {
      showChangeHandler?.({ table: 'entries' });
      showChangeHandler?.({ table: 'entries' });
      vi.advanceTimersByTime(400);
      await Promise.resolve();
    });
    expect(mockRefetch).toHaveBeenCalledOnce();

    await act(async () => {
      resolveFirst?.({ data: null });
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(mockRefetch).toHaveBeenCalledTimes(2);
  });
});
