import '@/test/utils/pageRenderWait';
import { Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@/test/utils/testUtils';
import { ReplicationSyncTestProvider } from '@/test/utils/ReplicationSyncTestProvider';
import type { ReplicationSyncContextValue } from '@/context/ReplicationSyncContext';
import { UserRole, type UserWithRoles } from '@/types/auth-types';
import { mockSupabase } from '@/test/mocks/supabase';

const judgeAssignmentSubscription = vi.hoisted(() => ({
  onChange: null as (() => void) | null,
}));

const judgeAssignmentData = vi.hoisted(() => ({
  getActive: vi.fn(),
  subscribe: vi.fn((onChange: () => void) => {
    judgeAssignmentSubscription.onChange = onChange;
    return vi.fn();
  }),
}));

const syncJudgeAssignments = vi.hoisted(() => vi.fn());

vi.mock('@/services/replication', () => ({
  replicatedArmbandsTable: {
    getByShow: vi.fn(async () => []),
    sync: vi.fn(),
    subscribe: vi.fn(() => vi.fn()),
  },
  replicatedShowsTable: {
    getShowById: vi.fn(),
    getAll: vi.fn().mockResolvedValue([]),
    subscribe: vi.fn(() => vi.fn()),
  },
  replicatedTrialsTable: {
    getTrialsByShow: vi.fn(),
    getAll: vi.fn().mockResolvedValue([]),
    subscribe: vi.fn(() => vi.fn()),
  },
  replicatedClassesTable: {
    getClassesByTrial: vi.fn(),
    getAll: vi.fn().mockResolvedValue([]),
    subscribe: vi.fn(() => vi.fn()),
  },
  replicatedEntriesTable: {
    getEntriesByShow: vi.fn(),
    getAll: vi.fn().mockResolvedValue([]),
    subscribe: vi.fn(() => vi.fn()),
  },
}));

vi.mock('@/services/database/judges', () => ({
  getActiveJudgeAssignmentsForShow: judgeAssignmentData.getActive,
  subscribeToJudgeAssignmentChanges: judgeAssignmentData.subscribe,
}));

const authState = vi.hoisted(() => ({
  hasRole: (_role: unknown): boolean => false,
  userWithRoles: null as UserWithRoles | null,
  user: null as { id?: string; is_anonymous?: boolean } | null,
}));

// The picker resolves the ringside role (for Class Options gating) the way the
// entry list does; this suite holds no RBAC role, so no one may manage classes.
vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({
    ...authState,
    personId: authState.userWithRoles?.databaseUserId ?? null,
    getUserRoles: () => [],
  }),
  getPrimaryRole: () => null,
}));

vi.mock('@/features/offline-readiness/OfflineReadyBadge', () => ({
  OfflineReadyBadge: () => <button type="button">Save for show day</button>,
}));

import { AtShowClassListPage } from './AtShowClassListPage';
import {
  replicatedClassesTable,
  replicatedEntriesTable,
  replicatedShowsTable,
  replicatedTrialsTable,
} from '@/services/replication';

const NOVICE_A = {
  id: 'class-a',
  element: 'Container',
  level: 'Novice',
  section: 'A',
  classStatus: 'no-status',
  classOrder: 2,
  judgeName: 'Judge J',
};
const NOVICE_B = { ...NOVICE_A, id: 'class-b', section: 'B', classOrder: 3 };
const INTERIOR_EXCELLENT = {
  id: 'class-c',
  element: 'Interior',
  level: 'Excellent',
  section: '-',
  classStatus: 'setup',
  classOrder: 1,
  judgeName: 'Judge J',
};
const BURIED_ADVANCED = {
  id: 'class-e',
  element: 'Buried',
  level: 'Advanced',
  section: '-',
  classStatus: 'setup',
  classOrder: 4,
  judgeName: 'Judge K',
};

const settledSyncStatus: ReplicationSyncContextValue['status'] = {
  isSyncing: false,
  lastSyncAt: new Date('2026-06-01T12:00:00Z'),
  error: null,
  tablesStatus: {
    shows: 'success',
    trials: 'success',
    classes: 'success',
    entries: 'success',
  },
};

function seedClassList() {
  vi.mocked(replicatedShowsTable.getShowById).mockResolvedValue({
    name: 'Spring Trial',
    organization: 'AKC Scent Work',
  } as never);
  vi.mocked(replicatedTrialsTable.getTrialsByShow).mockResolvedValue([
    { id: 'trial-1', trialNumber: 1, date: '2026-06-01' },
  ] as never);
  vi.mocked(replicatedClassesTable.getClassesByTrial).mockResolvedValue([
    NOVICE_A,
    NOVICE_B,
    INTERIOR_EXCELLENT,
    BURIED_ADVANCED,
  ] as never);
  vi.mocked(replicatedEntriesTable.getEntriesByShow).mockResolvedValue([
    { id: 'entry-a', classId: 'class-a', isScored: true },
    { id: 'entry-c', classId: 'class-c', isScored: false },
  ] as never);
  judgeAssignmentData.getActive.mockResolvedValue([]);
}

function renderPage(syncStatus = settledSyncStatus, initialRoute = '/at-show/show-1') {
  return render(
    <ReplicationSyncTestProvider
      value={{
        status: syncStatus,
        triggerSync: vi.fn(),
        syncTable: syncJudgeAssignments,
      }}
    >
      <Routes>
        <Route path="/at-show/:showId" element={<AtShowClassListPage />} />
      </Routes>
    </ReplicationSyncTestProvider>,
    { initialRoute }
  );
}

describe('AtShowClassListPage Your ring', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // clearAllMocks keeps queued *Once values; a timed-out sibling's leftovers
    // must not leak into the next shuffled test.
    judgeAssignmentData.getActive.mockReset();
    judgeAssignmentData.getActive.mockResolvedValue([]);
    window.localStorage.clear();
    judgeAssignmentSubscription.onChange = null;
    syncJudgeAssignments.mockReset();
    syncJudgeAssignments.mockResolvedValue(undefined);
    authState.hasRole = () => false;
    authState.userWithRoles = null;
    authState.user = null;
    seedClassList();
  });

  it('pins exactly the signed-in judge assignments live-first without requiring favorites', async () => {
    authState.hasRole = role => role === UserRole.JUDGE;
    authState.userWithRoles = { databaseUserId: 'judge-1' } as UserWithRoles;
    authState.user = { is_anonymous: false };
    window.localStorage.setItem('favorites_show-1_trial-1', JSON.stringify(['class-c']));
    judgeAssignmentData.getActive.mockResolvedValue([
      {
        id: 'assignment-live',
        personId: 'judge-1',
        classId: 'class-a',
        status: 'confirmed',
      },
      {
        id: 'assignment-favorite',
        personId: 'judge-1',
        classId: 'class-c',
        status: 'invited',
      },
    ] as never);

    renderPage();

    const yourRing = await screen.findByRole('region', { name: 'Your ring' });
    const liveClass = within(yourRing).getByText(/Container Novice/);
    const favoriteSetupClass = within(yourRing).getByText(/Interior Excellent/);
    expect(liveClass.compareDocumentPosition(favoriteSetupClass)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    );
    expect(within(yourRing).queryByText(/Buried Advanced/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Buried Advanced/)).not.toBeInTheDocument();
    expect(screen.getAllByText(/Container Novice/)).toHaveLength(1);
    expect(screen.getAllByText(/Interior Excellent/)).toHaveLength(1);
    expect(screen.queryByTestId('at-show-trial-trial-1')).not.toBeInTheDocument();
  });

  it('keeps an assigned completed class reachable from the Completed tab', async () => {
    authState.hasRole = role => role === UserRole.JUDGE;
    authState.userWithRoles = { databaseUserId: 'judge-1' } as UserWithRoles;
    authState.user = { is_anonymous: false };
    vi.mocked(replicatedClassesTable.getClassesByTrial).mockResolvedValue([
      INTERIOR_EXCELLENT,
      { ...BURIED_ADVANCED, classStatus: 'completed' },
    ] as never);
    judgeAssignmentData.getActive.mockResolvedValue(
      ['class-c', 'class-e'].map(classId => ({
        id: `assignment-${classId}`,
        personId: 'judge-1',
        classId,
        status: 'confirmed',
      })) as never
    );

    renderPage();

    const yourRing = await screen.findByRole('region', { name: 'Your ring' });
    expect(within(yourRing).queryByText(/Buried Advanced/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: /^Completed/ }));
    const completed = await screen.findByRole('region', { name: 'Your ring' });
    expect(within(completed).getByText(/Buried Advanced/)).toBeInTheDocument();
    expect(within(completed).queryByText(/Interior Excellent/)).not.toBeInTheDocument();
  });

  it('names each trial day on Your ring cards so same-name classes are distinguishable (MYK9-1165)', async () => {
    authState.hasRole = role => role === UserRole.JUDGE;
    authState.userWithRoles = { databaseUserId: 'judge-1' } as UserWithRoles;
    authState.user = { is_anonymous: false };
    vi.mocked(replicatedTrialsTable.getTrialsByShow).mockResolvedValue([
      { id: 'trial-1', trialNumber: 1, date: '2026-10-06' },
      { id: 'trial-2', trialNumber: 1, date: '2026-10-07' },
    ] as never);
    vi.mocked(replicatedClassesTable.getClassesByTrial).mockImplementation((async (
      trialId: string
    ) => [
      { ...NOVICE_A, id: trialId === 'trial-1' ? 'day1-a' : 'day2-a', section: '-' },
    ]) as never);
    judgeAssignmentData.getActive.mockResolvedValue([
      { id: 'as-1', personId: 'judge-1', classId: 'day1-a', status: 'confirmed' },
      { id: 'as-2', personId: 'judge-1', classId: 'day2-a', status: 'confirmed' },
    ] as never);

    renderPage();

    const yourRing = await screen.findByRole('region', { name: 'Your ring' });
    // Both days are past: the most recent opens, the other starts collapsed.
    expect(
      within(yourRing).getByRole('button', { name: /Collapse .*Oct 7, 2026/ })
    ).toBeInTheDocument();
    fireEvent.click(within(yourRing).getByRole('button', { name: /Expand .*Oct 6, 2026/ }));
    await waitFor(() => expect(within(yourRing).getAllByText(/Container Novice/)).toHaveLength(2));
  });

  it("leads Your ring with today's card, labels it Today, and sinks past days (MYK9-1224)", async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-16T15:00:00Z'));
    try {
      authState.hasRole = role => role === UserRole.JUDGE;
      authState.userWithRoles = { databaseUserId: 'judge-1' } as UserWithRoles;
      authState.user = { is_anonymous: false };
      const dates = ['2026-10-14', '2026-10-16', '2026-10-17'];
      vi.mocked(replicatedTrialsTable.getTrialsByShow).mockResolvedValue(
        dates.map((date, i) => ({
          id: `trial-${i + 1}`,
          trialNumber: i + 1,
          date,
          timezone: 'America/New_York',
        })) as never
      );
      vi.mocked(replicatedClassesTable.getClassesByTrial).mockImplementation((async (
        trialId: string
      ) => [{ ...NOVICE_A, id: `${trialId}-a`, section: '-' }]) as never);
      judgeAssignmentData.getActive.mockResolvedValue(
        dates.map((_, i) => ({
          id: `as-${i}`,
          personId: 'judge-1',
          classId: `trial-${i + 1}-a`,
          status: 'confirmed',
        })) as never
      );

      renderPage();

      const yourRing = await screen.findByRole('region', { name: 'Your ring' });
      // One group per trial, in day order; only today's starts open.
      const headers = await waitFor(() => {
        const found = within(yourRing).getAllByRole('button', { name: /^(Collapse|Expand) / });
        expect(found).toHaveLength(3);
        return found;
      });
      expect(headers.map(h => h.getAttribute('aria-label'))).toEqual([
        expect.stringMatching(/^Collapse .*Oct 16/),
        expect.stringMatching(/^Expand .*Oct 17/),
        expect.stringMatching(/^Expand .*Oct 14/),
      ]);
      expect(headers[0]).toHaveTextContent('Today');
      expect(within(yourRing).getAllByText(/Today/)).toHaveLength(1);
      expect(yourRing.querySelectorAll('li')).toHaveLength(1);
      expect(yourRing.querySelector('li')).toHaveAttribute('data-day-bucket', 'today');

      fireEvent.click(headers[1]!);
      fireEvent.click(headers[2]!);
      const items = await waitFor(() => {
        const found = yourRing.querySelectorAll('li');
        expect(found).toHaveLength(3);
        return found;
      });
      expect(items[2]).toHaveAttribute('data-day-bucket', 'past');
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps trial sections for broader staff who also judge', async () => {
    authState.hasRole = role => role === UserRole.JUDGE || role === UserRole.SECRETARY;
    authState.userWithRoles = { databaseUserId: 'judge-secretary-1' } as UserWithRoles;
    authState.user = { is_anonymous: false };
    judgeAssignmentData.getActive.mockResolvedValue([
      {
        id: 'assignment-a',
        personId: 'judge-secretary-1',
        classId: 'class-a',
        status: 'confirmed',
      },
    ] as never);

    renderPage();

    expect(await screen.findByTestId('at-show-trial-trial-1')).toBeInTheDocument();
    expect(screen.getByText(/Buried Advanced/)).toBeInTheDocument();
  });

  it('keeps the class list stable while the judge assignment cache is loading', async () => {
    authState.hasRole = role => role === UserRole.JUDGE;
    authState.userWithRoles = { databaseUserId: 'judge-1' } as UserWithRoles;
    authState.user = { is_anonymous: false };
    let resolveAssignments: (assignments: never[]) => void = () => undefined;
    judgeAssignmentData.getActive.mockReturnValue(
      new Promise(resolve => {
        resolveAssignments = resolve;
      })
    );

    renderPage();

    await waitFor(() => expect(replicatedClassesTable.getClassesByTrial).toHaveBeenCalled());
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.getByRole('status', { name: 'Loading at-show classes' })).toBeInTheDocument();
    expect(screen.queryByText(/Container Novice/)).not.toBeInTheDocument();

    resolveAssignments([]);
    expect(await screen.findByText('No classes assigned yet')).toBeInTheDocument();
  });

  it('waits for the first judge assignment sync before accepting an empty cache', async () => {
    authState.hasRole = role => role === UserRole.JUDGE;
    authState.userWithRoles = { databaseUserId: 'judge-1' } as UserWithRoles;
    authState.user = { is_anonymous: false };

    renderPage({
      ...settledSyncStatus,
      isSyncing: true,
      lastSyncAt: null,
      tablesStatus: {
        ...settledSyncStatus.tablesStatus,
        judge_assignments: 'syncing',
      },
    });

    await waitFor(() => expect(judgeAssignmentData.getActive).toHaveBeenCalled());
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.getByRole('status', { name: 'Loading at-show classes' })).toBeInTheDocument();
    expect(screen.queryByText(/Container Novice/)).not.toBeInTheDocument();
  });

  it('refreshes a previously synced empty cache before hiding Your ring', async () => {
    authState.hasRole = role => role === UserRole.JUDGE;
    authState.userWithRoles = { databaseUserId: 'judge-1' } as UserWithRoles;
    authState.user = { is_anonymous: false };
    judgeAssignmentData.getActive
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        { id: 'assignment-a', personId: 'judge-1', classId: 'class-a', status: 'confirmed' },
      ] as never);

    renderPage({
      ...settledSyncStatus,
      tablesStatus: {
        ...settledSyncStatus.tablesStatus,
        judge_assignments: 'success',
      },
    });

    const yourRing = await screen.findByRole('region', { name: 'Your ring' });
    expect(within(yourRing).getByText(/Container Novice/)).toBeInTheDocument();
    expect(syncJudgeAssignments).toHaveBeenCalledTimes(1);
    expect(syncJudgeAssignments).toHaveBeenCalledWith('judge_assignments');
  });

  it('settles on a plain "not on this device" page offline rather than waiting for a sync or claiming no assignments', async () => {
    authState.hasRole = role => role === UserRole.JUDGE;
    authState.userWithRoles = { databaseUserId: 'judge-1' } as UserWithRoles;
    authState.user = { is_anonymous: false };
    const onlineSpy = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);

    try {
      renderPage({
        ...settledSyncStatus,
        lastSyncAt: null,
        tablesStatus: {
          ...settledSyncStatus.tablesStatus,
          judge_assignments: 'idle',
        },
      });

      // The guarantee this test was written for (#1452, "keep assignment
      // matching offline-safe") is the ABSENCE of a spinner: an empty cached
      // result must settle, not hang. That still holds.
      //
      // What changed is the claim made once it settles. judge_assignments has
      // never synced on this device, so an empty cache is unknown rather than
      // authoritative, and "your secretary has not assigned you" was a
      // statement about the secretary drawn from a table that was never read.
      // The page names what is missing and lists no one else's classes.
      expect(
        await screen.findByText('Your classes are not on this device yet')
      ).toBeInTheDocument();
      expect(screen.queryByText(/Container Novice/)).not.toBeInTheDocument();
      expect(screen.queryByText('No classes assigned yet')).not.toBeInTheDocument();
      expect(
        screen.queryByRole('status', { name: 'Loading at-show classes' })
      ).not.toBeInTheDocument();
    } finally {
      onlineSpy.mockRestore();
    }
  });

  it('sorts a combined A/B row live-first when section B is live', async () => {
    authState.hasRole = role => role === UserRole.JUDGE;
    authState.userWithRoles = { databaseUserId: 'judge-1' } as UserWithRoles;
    authState.user = { is_anonymous: false };
    vi.mocked(replicatedClassesTable.getClassesByTrial).mockResolvedValue([
      NOVICE_A,
      { ...NOVICE_B, classStatus: 'in_progress' },
      INTERIOR_EXCELLENT,
      BURIED_ADVANCED,
    ] as never);
    vi.mocked(replicatedEntriesTable.getEntriesByShow).mockResolvedValue([
      { id: 'entry-a', classId: 'class-a', isScored: false },
      { id: 'entry-c', classId: 'class-c', isScored: false },
    ] as never);
    judgeAssignmentData.getActive.mockResolvedValue([
      { id: 'assignment-a', personId: 'judge-1', classId: 'class-a', status: 'confirmed' },
      { id: 'assignment-b', personId: 'judge-1', classId: 'class-b', status: 'confirmed' },
      { id: 'assignment-c', personId: 'judge-1', classId: 'class-c', status: 'confirmed' },
    ] as never);

    renderPage();

    const yourRing = await screen.findByRole('region', { name: 'Your ring' });
    const combinedLiveClass = within(yourRing).getByText(/Container Novice A & B/);
    const setupClass = within(yourRing).getByText(/Interior Excellent/);
    expect(combinedLiveClass.compareDocumentPosition(setupClass)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    );
  });

  it('shows a clear no-assignment state without unrelated classes', async () => {
    authState.hasRole = role => role === UserRole.JUDGE;
    authState.userWithRoles = { databaseUserId: 'judge-without-assignments' } as UserWithRoles;
    authState.user = { is_anonymous: false };

    renderPage();

    expect(await screen.findByText('No classes assigned yet')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Your ring' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Container Novice/)).not.toBeInTheDocument();
  });

  // MYK9-3345: "Go to show day" sends `?view=mine`. A judge entered at a show they do not
  // judge must get their own dog, and must be able to come back from "See all classes".
  it('shows a judge with no assignment their own dog, with a way back from all classes', async () => {
    authState.hasRole = role => role === UserRole.JUDGE;
    authState.userWithRoles = { databaseUserId: 'judge-without-assignments' } as UserWithRoles;
    authState.user = { id: 'user-1', is_anonymous: false };
    mockSupabase.rpc.mockImplementation(
      (fn: string) =>
        Promise.resolve({
          data:
            fn === 'get_account_today_entries'
              ? [{ entry_id: 'entry-own', show_id: 'show-1', show_name: 'Spring Trial' }]
              : null,
          error: null,
        }) as never
    );
    vi.mocked(replicatedEntriesTable.getEntriesByShow).mockResolvedValue([
      { id: 'entry-own', showId: 'show-1', classId: 'class-a', dogCallName: 'Rex' },
    ] as never);

    renderPage(settledSyncStatus, '/at-show/show-1?view=mine');

    expect(await screen.findByText('Rex')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save for show day' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'See all classes' }));
    expect(await screen.findByText('No classes assigned yet')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Your dogs today' }));
    expect(await screen.findByText('Rex')).toBeInTheDocument();
  });

  it('keeps the way back to their dog when the judge assignments cannot be read', async () => {
    authState.hasRole = role => role === UserRole.JUDGE;
    // No person pairing, so which classes are theirs is unknown.
    authState.user = { id: 'user-1', is_anonymous: false };
    mockSupabase.rpc.mockImplementation(
      (fn: string) =>
        Promise.resolve({
          data:
            fn === 'get_account_today_entries'
              ? [{ entry_id: 'entry-own', show_id: 'show-1', show_name: 'Spring Trial' }]
              : null,
          error: null,
        }) as never
    );
    vi.mocked(replicatedEntriesTable.getEntriesByShow).mockResolvedValue([
      { id: 'entry-own', showId: 'show-1', classId: 'class-a', dogCallName: 'Rex' },
    ] as never);

    renderPage(settledSyncStatus, '/at-show/show-1?view=all');

    fireEvent.click(await screen.findByRole('button', { name: 'Your dogs today' }));
    expect(await screen.findByText('Rex')).toBeInTheDocument();
  });

  it('gives staff whose dogs cannot be read the empty view, with all classes one tap away', async () => {
    authState.hasRole = role => role === UserRole.SECRETARY;
    authState.user = { id: 'user-1', is_anonymous: false };
    mockSupabase.rpc.mockImplementation(
      () => Promise.resolve({ data: null, error: { message: 'offline' } }) as never
    );

    renderPage(settledSyncStatus, '/at-show/show-1?view=mine');

    expect(await screen.findByText(/haven't loaded yet/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'See all classes' }));
    expect(await screen.findByText(/Container Novice/)).toBeInTheDocument();
  });

  it('does not guess a judge identity for an anonymous passcode session', async () => {
    authState.hasRole = role => role === UserRole.JUDGE;
    authState.userWithRoles = { databaseUserId: 'should-not-be-used' } as UserWithRoles;
    authState.user = { is_anonymous: true };

    renderPage();

    expect(await screen.findByText(/Container Novice/)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Your ring' })).not.toBeInTheDocument();
    expect(judgeAssignmentData.getActive).not.toHaveBeenCalled();
  });

  it('refreshes Your ring when replicated judge assignments change', async () => {
    authState.hasRole = role => role === UserRole.JUDGE;
    authState.userWithRoles = { databaseUserId: 'judge-1' } as UserWithRoles;
    authState.user = { is_anonymous: false };
    judgeAssignmentData.getActive.mockResolvedValueOnce([] as never).mockResolvedValue([
      {
        id: 'assignment-live',
        personId: 'judge-1',
        classId: 'class-a',
        status: 'confirmed',
      },
    ] as never);

    renderPage();

    expect(await screen.findByText('No classes assigned yet')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Your ring' })).not.toBeInTheDocument();
    act(() => judgeAssignmentSubscription.onChange?.());

    const yourRing = await screen.findByRole('region', { name: 'Your ring' });
    expect(within(yourRing).getByText(/Container Novice/)).toBeInTheDocument();
  });

  // MYK9-769: a failed assignment read is UNKNOWN, not "none". It used to put a
  // judge-only account on a page with no classes at all — a dead end at the
  // ring. Like an unresolved identity, it now shows the "not on this device"
  // page with a retry, never the whole show (MYK9-2014).
  it('lists no classes and offers a retry when assignments fail to load', async () => {
    authState.hasRole = role => role === UserRole.JUDGE;
    authState.userWithRoles = { databaseUserId: 'judge-1' } as UserWithRoles;
    authState.user = { is_anonymous: false };
    judgeAssignmentData.getActive.mockRejectedValueOnce(new Error('IndexedDB unavailable'));

    const { user } = renderPage();

    // Generous wait: four class reads, the at-show sync effect and the failed
    // judge read all settle first, which can pass 1s in a loaded shuffled run.
    expect(
      await screen.findByText('Your classes are not on this device yet', {}, { timeout: 5000 })
    ).toBeInTheDocument();
    expect(screen.queryByText(/Container Novice/)).not.toBeInTheDocument();
    expect(screen.queryByText("We couldn't load your judge assignments")).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(syncJudgeAssignments).toHaveBeenCalledWith('judge_assignments');
  });
});
