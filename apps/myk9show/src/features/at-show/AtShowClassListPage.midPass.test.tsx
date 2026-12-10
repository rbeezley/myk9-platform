import '@/test/utils/pageRenderWait';
/**
 * MYK9-2906: tables report synced the moment their download lands, a beat before the picker's own
 * local reads have re-read them. While a pass runs and the list is empty, the picker waits for
 * those reads instead of claiming the show has no classes.
 */
import { Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { render, screen, waitFor } from '@/test/utils/testUtils';
import { ReplicationSyncTestProvider } from '@/test/utils/ReplicationSyncTestProvider';
import type { ReplicationSyncContextValue } from '@/context/ReplicationSyncContext';
import type { UserWithRoles } from '@/types/auth-types';

const judgeAssignmentData = vi.hoisted(() => ({
  getActive: vi.fn(),
  subscribe: vi.fn(() => vi.fn()),
}));

vi.mock('@/services/replication', () => ({
  replicatedArmbandsTable: {
    getByShow: vi.fn(async () => []),
    sync: vi.fn(),
    subscribe: vi.fn(() => vi.fn()),
  },
  replicatedShowsTable: { getShowById: vi.fn(), subscribe: vi.fn(() => vi.fn()) },
  replicatedTrialsTable: {
    getTrialsByShow: vi.fn(),
    getSyncMetadata: vi.fn(),
    subscribe: vi.fn(() => vi.fn()),
  },
  replicatedClassesTable: {
    getClassesByTrial: vi.fn(),
    getSyncMetadata: vi.fn(),
    subscribe: vi.fn(() => vi.fn()),
  },
  replicatedEntriesTable: { getEntriesByShow: vi.fn(), subscribe: vi.fn(() => vi.fn()) },
}));

vi.mock('@/services/database/judges', () => ({
  getActiveJudgeAssignmentsForShow: judgeAssignmentData.getActive,
  subscribeToJudgeAssignmentChanges: judgeAssignmentData.subscribe,
}));

const authState = vi.hoisted(() => ({
  hasRole: (_role: unknown): boolean => false,
  userWithRoles: null as UserWithRoles | null,
  user: null as { is_anonymous?: boolean; app_metadata?: unknown } | null,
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

import { AtShowClassListPage } from './AtShowClassListPage';
import {
  replicatedClassesTable,
  replicatedEntriesTable,
  replicatedShowsTable,
  replicatedTrialsTable,
} from '@/services/replication';

const CONTAINER_NOVICE = {
  id: 'class-a',
  element: 'Container',
  level: 'Novice',
  section: '-',
  classStatus: 'setup',
  classOrder: 1,
  judgeName: 'Judge J',
};

const midPassStatus: ReplicationSyncContextValue['status'] = {
  isSyncing: true,
  lastSyncAt: null,
  error: null,
  tablesStatus: {
    shows: 'success',
    trials: 'success',
    classes: 'success',
    entries: 'success',
    armbands: 'syncing',
  },
};

describe('AtShowClassListPage mid-pass empty state (MYK9-2906)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    authState.hasRole = () => false;
    authState.userWithRoles = null;
    authState.user = null;
    vi.mocked(replicatedTrialsTable.getSyncMetadata).mockResolvedValue(null as never);
    vi.mocked(replicatedClassesTable.getSyncMetadata).mockResolvedValue(null as never);
    vi.mocked(replicatedShowsTable.getShowById).mockResolvedValue({
      id: 'show-1',
      name: 'Spring Trial',
      organization: 'AKC Scent Work',
    } as never);
    vi.mocked(replicatedTrialsTable.getTrialsByShow).mockResolvedValue([
      { id: 'trial-1', showId: 'show-1', trialNumber: 1 },
    ] as never);
    vi.mocked(replicatedEntriesTable.getEntriesByShow).mockResolvedValue([] as never);
    judgeAssignmentData.getActive.mockResolvedValue([]);
  });

  it('keeps the skeleton while the class read is in flight, then shows the classes', async () => {
    let finishRead!: (rows: unknown[]) => void;
    const gate = new Promise<unknown[]>(resolve => (finishRead = resolve));
    vi.mocked(replicatedClassesTable.getClassesByTrial).mockImplementation(() => gate as never);

    render(
      <ReplicationSyncTestProvider
        value={{ status: midPassStatus, triggerSync: vi.fn(), syncTable: vi.fn() }}
      >
        <Routes>
          <Route path="/at-show/:showId" element={<AtShowClassListPage />} />
        </Routes>
      </ReplicationSyncTestProvider>,
      { initialRoute: '/at-show/show-1' }
    );

    expect(
      await screen.findByRole('status', { name: 'Loading at-show classes' })
    ).toBeInTheDocument();
    expect(screen.queryByText(/This show has no classes yet/)).not.toBeInTheDocument();

    finishRead([CONTAINER_NOVICE]);

    expect(await screen.findByText(/Container Novice/)).toBeInTheDocument();
  });

  it('goes back to the skeleton when a settled empty read is re-read after a download lands', async () => {
    const SKELETON = { name: 'Loading at-show classes' };
    let finishReRead!: (rows: unknown[]) => void;
    const reRead = new Promise<unknown[]>(resolve => (finishReRead = resolve));
    vi.mocked(replicatedClassesTable.getClassesByTrial)
      .mockResolvedValueOnce([] as never)
      .mockImplementation(() => reRead as never);

    render(
      <ReplicationSyncTestProvider
        value={{ status: midPassStatus, triggerSync: vi.fn(), syncTable: vi.fn() }}
      >
        <Routes>
          <Route path="/at-show/:showId" element={<AtShowClassListPage />} />
        </Routes>
      </ReplicationSyncTestProvider>,
      { initialRoute: '/at-show/show-1' }
    );

    await waitFor(() => expect(screen.queryByRole('status', SKELETON)).not.toBeInTheDocument());

    // The classes download lands: the table notifies, and the picker re-reads the replica.
    const notify = vi.mocked(replicatedClassesTable.subscribe).mock.calls[0]![0] as () => void;
    act(() => notify());

    expect(await screen.findByRole('status', SKELETON)).toBeInTheDocument();
    finishReRead([CONTAINER_NOVICE]);
    expect(await screen.findByText(/Container Novice/)).toBeInTheDocument();
  });

  it('keeps the skeleton when the trials have landed but the classes download has not', async () => {
    // MYK9-2915: a trial group exists with no classes yet, so the list is not "empty" by group count.
    vi.mocked(replicatedClassesTable.getClassesByTrial).mockResolvedValue([] as never);

    render(
      <ReplicationSyncTestProvider
        value={{
          status: {
            ...midPassStatus,
            tablesStatus: { ...midPassStatus.tablesStatus, classes: 'syncing', entries: 'idle' },
          },
          triggerSync: vi.fn(),
          syncTable: vi.fn(),
        }}
      >
        <Routes>
          <Route path="/at-show/:showId" element={<AtShowClassListPage />} />
        </Routes>
      </ReplicationSyncTestProvider>,
      { initialRoute: '/at-show/show-1' }
    );

    expect(
      await screen.findByRole('status', { name: 'Loading at-show classes' })
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(vi.mocked(replicatedClassesTable.getClassesByTrial)).toHaveBeenCalled()
    );
    expect(screen.queryByText(/This show has no classes yet/)).not.toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'Loading at-show classes' })).toBeInTheDocument();
  });

  it('does not swap a settled empty picker for a skeleton on a later routine poll (MYK9-2915)', async () => {
    vi.mocked(replicatedClassesTable.getClassesByTrial).mockResolvedValue([] as never);
    const settled: ReplicationSyncContextValue['status'] = {
      ...midPassStatus,
      isSyncing: false,
      tablesStatus: { ...midPassStatus.tablesStatus, armbands: 'success' },
    };
    const poll: ReplicationSyncContextValue['status'] = {
      ...midPassStatus,
      tablesStatus: { ...midPassStatus.tablesStatus, classes: 'syncing', entries: 'syncing' },
    };
    const tree = (status: ReplicationSyncContextValue['status']) => (
      <ReplicationSyncTestProvider value={{ status, triggerSync: vi.fn(), syncTable: vi.fn() }}>
        <Routes>
          <Route path="/at-show/:showId" element={<AtShowClassListPage />} />
        </Routes>
      </ReplicationSyncTestProvider>
    );

    const { rerender } = render(tree(settled), { initialRoute: '/at-show/show-1' });
    expect(await screen.findByText(/This show has no classes yet/)).toBeInTheDocument();

    rerender(tree(poll));

    expect(screen.getByText(/This show has no classes yet/)).toBeInTheDocument();
    expect(
      screen.queryByRole('status', { name: 'Loading at-show classes' })
    ).not.toBeInTheDocument();
  });

  it('keeps a populated picker on screen while a background sync re-reads it', async () => {
    let finishReRead!: (rows: unknown[]) => void;
    const reRead = new Promise<unknown[]>(resolve => (finishReRead = resolve));
    vi.mocked(replicatedClassesTable.getClassesByTrial)
      .mockResolvedValueOnce([CONTAINER_NOVICE] as never)
      .mockImplementation(() => reRead as never);

    render(
      <ReplicationSyncTestProvider
        value={{ status: midPassStatus, triggerSync: vi.fn(), syncTable: vi.fn() }}
      >
        <Routes>
          <Route path="/at-show/:showId" element={<AtShowClassListPage />} />
        </Routes>
      </ReplicationSyncTestProvider>,
      { initialRoute: '/at-show/show-1' }
    );
    expect(await screen.findByText(/Container Novice/)).toBeInTheDocument();

    const notify = vi.mocked(replicatedClassesTable.subscribe).mock.calls[0]![0] as () => void;
    act(() => notify());
    await waitFor(() =>
      expect(vi.mocked(replicatedClassesTable.getClassesByTrial).mock.calls.length).toBeGreaterThan(
        1
      )
    );

    expect(screen.getByText(/Container Novice/)).toBeInTheDocument();
    expect(
      screen.queryByRole('status', { name: 'Loading at-show classes' })
    ).not.toBeInTheDocument();
    finishReRead([CONTAINER_NOVICE]);
  });
});
