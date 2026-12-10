import '@/test/utils/pageRenderWait';
/**
 * Offline truthfulness for the at-show class picker.
 *
 * The picker reads IndexedDB but inherited React Query's default
 * networkMode:'online', so offline every query PAUSED: `isLoading` false,
 * `data` undefined, `error` null. Each branch downstream read that settled
 * shape as a fact about the show. These tests pin the three claims that were
 * wrong, using the real pause mechanism (`onlineManager.setOnline(false)`)
 * rather than a stubbed hook -- a hand-stubbed "offline" cannot reproduce a
 * paused query, which is the whole defect.
 */
import { Route, Routes } from 'react-router-dom';
import { onlineManager } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import { ReplicationSyncTestProvider } from '@/test/utils/ReplicationSyncTestProvider';
import type { ReplicationSyncContextValue } from '@/context/ReplicationSyncContext';
import { UserRole, type UserWithRoles } from '@/types/auth-types';

const judgeAssignmentData = vi.hoisted(() => ({
  getActive: vi.fn(),
  subscribe: vi.fn(() => vi.fn()),
}));

// The show's own download is not what these tests exercise; a clean one keeps the empty state truthful.
vi.mock('./atShowDataAdapter', async importOriginal => ({
  ...(await importOriginal<typeof import('./atShowDataAdapter')>()),
  syncAtShowData: vi.fn(async () => ({ success: true })),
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

import { resetShowDownloadSettled } from './useShowDownloadState';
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

/** Every table 'idle': what the provider reports offline, since it skips sync. */
const neverSyncedStatus: ReplicationSyncContextValue['status'] = {
  isSyncing: false,
  lastSyncAt: null,
  error: null,
  tablesStatus: { shows: 'idle', trials: 'idle', classes: 'idle', entries: 'idle' },
};

const syncedStatus: ReplicationSyncContextValue['status'] = {
  isSyncing: false,
  lastSyncAt: new Date('2026-06-01T12:00:00Z'),
  error: null,
  tablesStatus: { shows: 'success', trials: 'success', classes: 'success', entries: 'success' },
};

function seedPrimedDevice() {
  vi.mocked(replicatedShowsTable.getShowById).mockResolvedValue({
    name: 'Spring Trial',
    organization: 'AKC Scent Work',
  } as never);
  vi.mocked(replicatedTrialsTable.getTrialsByShow).mockResolvedValue([
    { id: 'trial-1', trialNumber: 1, date: '2026-06-01' },
  ] as never);
  vi.mocked(replicatedClassesTable.getClassesByTrial).mockResolvedValue([
    CONTAINER_NOVICE,
  ] as never);
  vi.mocked(replicatedEntriesTable.getEntriesByShow).mockResolvedValue([] as never);
  judgeAssignmentData.getActive.mockResolvedValue([]);
}

/** Nothing has ever reached this device's IndexedDB. */
function seedColdDevice() {
  vi.mocked(replicatedShowsTable.getShowById).mockResolvedValue(null as never);
  vi.mocked(replicatedTrialsTable.getTrialsByShow).mockResolvedValue([] as never);
  vi.mocked(replicatedClassesTable.getClassesByTrial).mockResolvedValue([] as never);
  vi.mocked(replicatedEntriesTable.getEntriesByShow).mockResolvedValue([] as never);
  judgeAssignmentData.getActive.mockResolvedValue([]);
}

function seedHydratedEmptyShow() {
  vi.mocked(replicatedShowsTable.getShowById).mockResolvedValue({
    id: 'show-1',
    name: 'Spring Trial',
    organization: 'AKC Scent Work',
  } as never);
  vi.mocked(replicatedTrialsTable.getTrialsByShow).mockResolvedValue([
    { id: 'trial-1', showId: 'show-1', trialNumber: 1 },
  ] as never);
  vi.mocked(replicatedClassesTable.getClassesByTrial).mockResolvedValue([] as never);
  vi.mocked(replicatedEntriesTable.getEntriesByShow).mockResolvedValue([] as never);
  vi.mocked(replicatedTrialsTable.getSyncMetadata).mockResolvedValue({
    expectedRemoteRows: 1,
  } as never);
  vi.mocked(replicatedClassesTable.getSyncMetadata).mockResolvedValue({
    expectedRemoteRows: 0,
  } as never);
  judgeAssignmentData.getActive.mockResolvedValue([]);
}

/**
 * Going offline moves TWO things that this page reads independently:
 * react-query's `onlineManager` (which decides whether a query pauses) and
 * `navigator.onLine` (which `useOnlineStatus` reads). Moving only one leaves a
 * state a real browser never produces, so the helper moves both together.
 */
function goOffline() {
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: false });
  onlineManager.setOnline(false);
}

function goOnline() {
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: true });
  onlineManager.setOnline(true);
}

function renderPage(syncStatus: ReplicationSyncContextValue['status']) {
  return render(
    <ReplicationSyncTestProvider
      value={{ status: syncStatus, triggerSync: vi.fn(), syncTable: vi.fn() }}
    >
      <Routes>
        <Route path="/at-show/:showId" element={<AtShowClassListPage />} />
      </Routes>
    </ReplicationSyncTestProvider>,
    { initialRoute: '/at-show/show-1' }
  );
}

describe('AtShowClassListPage offline truthfulness', () => {
  beforeEach(() => {
    resetShowDownloadSettled();
    vi.clearAllMocks();
    window.localStorage.clear();
    authState.hasRole = () => false;
    authState.userWithRoles = null;
    authState.user = null;
    vi.mocked(replicatedTrialsTable.getSyncMetadata).mockResolvedValue(null as never);
    vi.mocked(replicatedClassesTable.getSyncMetadata).mockResolvedValue(null as never);
  });

  afterEach(() => {
    // Global to react-query: leaking it offline fails every later suite.
    goOnline();
  });

  it('renders the cached classes offline instead of a skeleton that never resolves', async () => {
    // The device is primed, but the provider skips sync while offline so every
    // table stays 'idle' -- which the pending-first-sync helper counts as
    // "still loading" forever. The judge is at the ring with the whole show in
    // IndexedDB beneath them.
    seedPrimedDevice();
    goOffline();

    renderPage(neverSyncedStatus);

    expect(await screen.findByText(/Container Novice/)).toBeInTheDocument();
    expect(
      screen.queryByRole('status', { name: 'Loading at-show classes' })
    ).not.toBeInTheDocument();
  });

  it('does not tell an offline judge their secretary never assigned them', async () => {
    // Roles survive a cold offline boot via the MYK9-200 permissions cache;
    // databaseUserId does not, because it comes from a network `people` lookup.
    // So hasRole(JUDGE) is true while the identity is undefined -- assignments
    // are unknowable, and the page used to report them as absent.
    authState.hasRole = role => role === UserRole.JUDGE;
    authState.userWithRoles = {} as UserWithRoles; // no databaseUserId
    authState.user = { is_anonymous: false };
    seedPrimedDevice();
    goOffline();

    renderPage(neverSyncedStatus);

    // Never "no classes assigned", and never the whole show either: another
    // judge's classes are not this judge's to see (MYK9-2014).
    expect(await screen.findByText('Your classes are not on this device yet')).toBeInTheDocument();
    expect(screen.queryByText(/Container Novice/)).not.toBeInTheDocument();
    expect(screen.queryByText(/No classes assigned yet/)).not.toBeInTheDocument();
    expect(screen.queryByText(/has not assigned you to a class/)).not.toBeInTheDocument();
  });

  describe('a judge whose device read of their assignments fails (MYK9-769)', () => {
    const judgeSyncedStatus: ReplicationSyncContextValue['status'] = {
      ...syncedStatus,
      tablesStatus: { ...syncedStatus.tablesStatus, judge_assignments: 'success' },
    };

    function signInAsIdentifiedJudge() {
      authState.hasRole = role => role === UserRole.JUDGE;
      authState.userWithRoles = { databaseUserId: 'judge-1' } as UserWithRoles;
      authState.user = { is_anonymous: false };
    }

    it('lists no classes and offers a retry when the read fails, never "No classes assigned yet"', async () => {
      signInAsIdentifiedJudge();
      seedPrimedDevice();
      judgeAssignmentData.getActive.mockRejectedValue(
        new Error('Could not read judge assignments on this device: IndexedDB read timed out')
      );

      renderPage(judgeSyncedStatus);

      expect(
        await screen.findByText('Your classes are not on this device yet', {}, { timeout: 5000 })
      ).toBeInTheDocument();
      expect(screen.queryByText(/Container Novice/)).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
      expect(screen.queryByText(/No classes assigned yet/)).not.toBeInTheDocument();
      expect(screen.queryByText("We couldn't load your judge assignments")).not.toBeInTheDocument();
    });

    it('positive control: a read that succeeds empty does say "No classes assigned yet"', async () => {
      signInAsIdentifiedJudge();
      seedPrimedDevice();
      judgeAssignmentData.getActive.mockResolvedValue([]);

      renderPage(judgeSyncedStatus);

      expect(await screen.findByText(/No classes assigned yet/)).toBeInTheDocument();
    });

    it('offers a signed-in judge the way back to the judge dashboard (MYK9-2018)', async () => {
      signInAsIdentifiedJudge();
      seedPrimedDevice();
      judgeAssignmentData.getActive.mockResolvedValue([]);

      renderPage(judgeSyncedStatus);

      expect(await screen.findByText(/No classes assigned yet/)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Back to Judge Dashboard' })).toBeInTheDocument();
    });

    it('offers a passcode session no way back to a dashboard it cannot open (MYK9-2018)', async () => {
      authState.user = {
        is_anonymous: true,
        app_metadata: {
          kind: 'ringside_passcode',
          show_id: 'show-1',
          ringside_role: 'judge',
          ringside_person_id: 'judge-1',
        },
      } as never;
      seedPrimedDevice();
      judgeAssignmentData.getActive.mockResolvedValue([]);

      renderPage(judgeSyncedStatus);

      expect(await screen.findByText(/No classes assigned yet/)).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Back to Judge Dashboard' })
      ).not.toBeInTheDocument();
    });
  });

  it('says the classes are not on this device rather than that the show has none', async () => {
    seedColdDevice();
    goOffline();

    renderPage(neverSyncedStatus);

    expect(await screen.findByText(/Classes not on this device yet/)).toBeInTheDocument();
    expect(screen.queryByText(/This show has no classes yet/)).not.toBeInTheDocument();
  });

  it('reports a persistently hydrated class-less show truthfully after a cold offline boot', async () => {
    seedHydratedEmptyShow();
    goOffline();

    renderPage(neverSyncedStatus);

    expect(await screen.findByText(/This show has no classes yet/)).toBeInTheDocument();
    expect(screen.queryByText(/Classes not on this device yet/)).not.toBeInTheDocument();
  });

  it('keeps conservative device copy when persisted hydration metadata cannot be read', async () => {
    seedHydratedEmptyShow();
    vi.mocked(replicatedTrialsTable.getSyncMetadata).mockRejectedValue(
      new Error('IndexedDB metadata read failed')
    );
    goOffline();

    renderPage(neverSyncedStatus);

    expect(await screen.findByText(/Classes not on this device yet/)).toBeInTheDocument();
    expect(screen.queryByText(/This show has no classes yet/)).not.toBeInTheDocument();
  });

  it('does not blame the show when the first sync errored while online', async () => {
    // Venue wifi that associates but does not carry. The table lands on
    // 'error', which the pending-first-sync helper does NOT count (it only
    // counts idle/syncing), and getAll() catches the read failure and returns
    // [] so the query reports no error either. Every signal says "settled and
    // empty" while nothing was ever read -- and the device IS online, so a
    // guard written only around connectivity misses it entirely.
    seedColdDevice();

    renderPage({
      ...neverSyncedStatus,
      // The sync ran and failed, so every scope it covers lands on 'error'.
      // Leaving siblings at 'idle' would be a state no failed sync produces,
      // and the skeleton would legitimately win because those really are
      // still pending.
      tablesStatus: { shows: 'error', trials: 'error', classes: 'error', entries: 'error' },
    });

    expect(await screen.findByText(/could not be loaded onto this device/i)).toBeInTheDocument();
    expect(screen.queryByText(/This show has no classes yet/)).not.toBeInTheDocument();
  });

  it('still reports a genuinely empty show as empty when online and synced', async () => {
    // The guard must not swallow the real zero: online, sync succeeded, and the
    // show truly has no classes.
    seedColdDevice();

    renderPage(syncedStatus);

    expect(await screen.findByText(/This show has no classes yet/)).toBeInTheDocument();
    expect(screen.queryByText(/Classes not on this device yet/)).not.toBeInTheDocument();
  });
});
