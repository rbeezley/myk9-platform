import '@/test/utils/pageRenderWait';
/**
 * MYK9-2906: tables report synced the moment their download lands, a beat before the picker's own
 * local reads have re-read them. While a pass runs and the list is empty, the picker waits for
 * those reads instead of claiming the show has no classes.
 */
import { Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createTestQueryClient, fireEvent, render, screen, waitFor } from '@/test/utils/testUtils';
import type { QueryClient } from '@tanstack/react-query';
import { ReplicationSyncTestProvider } from '@/test/utils/ReplicationSyncTestProvider';
import type { ReplicationSyncContextValue } from '@/context/ReplicationSyncContext';
import type { UserWithRoles } from '@/types/auth-types';

const judgeAssignmentData = vi.hoisted(() => ({
  getActive: vi.fn(),
  subscribe: vi.fn(() => vi.fn()),
}));

const showDownload = vi.hoisted(() => ({ sync: vi.fn() }));
vi.mock('./atShowDataAdapter', async importOriginal => ({
  ...(await importOriginal<typeof import('./atShowDataAdapter')>()),
  syncAtShowData: showDownload.sync,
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
    showDownload.sync.mockResolvedValue(undefined);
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

  const renderIdlePicker = (queryClient?: QueryClient) =>
    render(
      <ReplicationSyncTestProvider
        value={{
          status: { ...midPassStatus, isSyncing: false },
          triggerSync: vi.fn(),
          syncTable: vi.fn(),
        }}
      >
        <Routes>
          <Route path="/at-show/:showId" element={<AtShowClassListPage />} />
        </Routes>
      </ReplicationSyncTestProvider>,
      { initialRoute: '/at-show/show-1', ...(queryClient && { queryClient }) }
    );

  const proveEmptyShow = () => {
    vi.mocked(replicatedTrialsTable.getSyncMetadata).mockResolvedValue({
      expectedRemoteRows: 1,
    } as never);
    vi.mocked(replicatedClassesTable.getSyncMetadata).mockResolvedValue({
      expectedRemoteRows: 0,
    } as never);
  };

  it('keeps the skeleton while the first show download runs, then says there are no classes once the proof says so (MYK9-2917)', async () => {
    let finishDownload!: () => void;
    showDownload.sync.mockReturnValue(new Promise<void>(resolve => (finishDownload = resolve)));
    vi.mocked(replicatedClassesTable.getClassesByTrial).mockResolvedValue([] as never);

    renderIdlePicker();

    // Let the initial local reads (class list and proof) settle while the download is still blocked:
    // the skeleton must come from the download wait, not from the initial IndexedDB load.
    await waitFor(() => expect(replicatedTrialsTable.getSyncMetadata).toHaveBeenCalled());
    await act(async () => {});
    expect(screen.getByRole('status', { name: 'Loading at-show classes' })).toBeInTheDocument();
    expect(screen.queryByText(/This show has no classes yet/)).not.toBeInTheDocument();
    expect(screen.queryByText(/could not be loaded onto this device/)).not.toBeInTheDocument();

    proveEmptyShow();
    await act(async () => finishDownload());

    expect(await screen.findByText(/This show has no classes yet/)).toBeInTheDocument();
  });

  it('keeps a proven-empty picker on screen while a return visit downloads again (MYK9-2917)', async () => {
    showDownload.sync.mockReturnValue(new Promise<void>(() => {}));
    vi.mocked(replicatedClassesTable.getClassesByTrial).mockResolvedValue([] as never);
    proveEmptyShow();

    renderIdlePicker();

    expect(await screen.findByText(/This show has no classes yet/)).toBeInTheDocument();
  });

  it('says the classes could not be loaded when nothing proves they arrived, and Try again downloads again (MYK9-2917)', async () => {
    showDownload.sync.mockResolvedValue(undefined);
    vi.mocked(replicatedClassesTable.getClassesByTrial).mockResolvedValue([] as never);

    renderIdlePicker();

    expect(
      await screen.findByText(/classes could not be loaded onto this device/)
    ).toBeInTheDocument();
    expect(screen.queryByText(/This show has no classes yet/)).not.toBeInTheDocument();
    expect(showDownload.sync).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(showDownload.sync).toHaveBeenCalledTimes(2));
  });

  it('reopens a show whose first download failed on the recovery screen, not a skeleton (MYK9-2940)', async () => {
    showDownload.sync.mockRejectedValue(new Error('offline'));
    vi.mocked(replicatedClassesTable.getClassesByTrial).mockResolvedValue([] as never);

    const sessionClient = createTestQueryClient();
    const first = renderIdlePicker(sessionClient);
    expect(
      await screen.findByText(/classes could not be loaded onto this device/)
    ).toBeInTheDocument();
    first.unmount();

    showDownload.sync.mockReturnValue(new Promise<void>(() => {}));
    renderIdlePicker(sessionClient);

    expect(
      await screen.findByText(/classes could not be loaded onto this device/)
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('status', { name: 'Loading at-show classes' })
    ).not.toBeInTheDocument();
  });

  it('keeps a proven-empty picker on screen when an app-wide sync re-reads its classes (MYK9-2940)', async () => {
    const SKELETON = { name: 'Loading at-show classes' };
    showDownload.sync.mockResolvedValue(undefined);
    proveEmptyShow();
    vi.mocked(replicatedClassesTable.getClassesByTrial)
      .mockResolvedValueOnce([] as never)
      .mockImplementation(() => new Promise(() => {}) as never);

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
    expect(await screen.findByText(/This show has no classes yet/)).toBeInTheDocument();
    await act(async () => {});
    const readsBefore = vi.mocked(replicatedClassesTable.getClassesByTrial).mock.calls.length;

    const notify = vi.mocked(replicatedClassesTable.subscribe).mock.calls[0]![0] as () => void;
    act(() => notify());
    await waitFor(() =>
      expect(vi.mocked(replicatedClassesTable.getClassesByTrial).mock.calls.length).toBeGreaterThan(
        readsBefore
      )
    );

    expect(screen.getByText(/This show has no classes yet/)).toBeInTheDocument();
    expect(screen.queryByRole('status', SKELETON)).not.toBeInTheDocument();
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
