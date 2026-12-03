/**
 * MYK9-2693: Show Desk's finished class against the REAL replicated classes and entries tables
 * (fake-indexeddb) and the REAL class read, moved from `ResultsTab.realReplica.test.tsx` before
 * PR 3 deletes the Results class table. It pins the offline-first guarantee on Show Desk: a Fix
 * written to the replica reaches the scores without a reload, and the post waits for that
 * correction to reach the server.
 */
import type React from 'react';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { configure, getConfig } from '@testing-library/react';

import { render, screen, waitFor } from '@/test/utils/testUtils';
import { mockSupabase } from '@/test/mocks/supabase';
import { replicatedClassesTable, replicatedEntriesTable } from '@/services/replication';
import type { SyncableTrial, SyncableTrialClass } from '@/store/trial-store-types';
import { FocusedClassResults } from './FocusedClassResults';
import { FocusedClassResultsDataProvider } from './FocusedClassResultsData';
import { useShowClassPaperwork } from './useShowClassPaperwork';
import { signInReplicatedTable } from '@/test/utils/signedInReplication';

const SYNC = {
  _version: 1,
  _lastModified: new Date(0),
  _lastModifiedBy: '',
  _syncStatus: 'synced',
} as const;

const trial = {
  id: 'trial-1',
  showId: 'show-1',
  showName: 'Fall Trial',
  trialDate: '2026-10-10',
  trialNumber: '1',
  status: 'Scheduled',
  ...SYNC,
} as SyncableTrial;
const scheduleClass = (id: string, level: string, judgeSignedOffAt: string | null = null) =>
  ({
    id,
    element: 'Containers',
    level,
    section: '',
    judgeId: 'j',
    judgeName: 'Pat Judge',
    startTime: '09:00',
    status: 'Completed',
    entries: 0,
    judgeSignedOffAt,
    ...SYNC,
  }) as SyncableTrialClass;

const mocks = vi.hoisted(() => ({ schedule: {} as Record<string, unknown> }));
vi.mock('@/pages/secretary/useShowDeskScheduleRead', () => ({
  useShowDeskScheduleRead: () => mocks.schedule,
}));
const prints = vi.hoisted(() => ({ data: [] as unknown[] }));
vi.mock('@/features/show-map/cockpit/useShowPaperworkPrints', () => ({
  useShowPaperworkPrints: () => ({
    data: prints.data,
    isLoading: false,
    isError: false,
    syncFailed: false,
  }),
}));
// The show details have loaded with no extra judge assignments (MYK9-2116).
vi.mock('@/hooks/useFastShowDetails', () => ({
  useFastShowDetails: () => ({ show: { id: 'show-1', assignedJudges: [] } }),
}));

// Every wait here follows a real IndexedDB write, then a debounced table notice, then an async
// re-read (MYK9-1160). Under CPU load plus coverage that chain outlasts the 1000ms default and a
// `toBeDisabled()` waitFor timed out on a button that was about to lock. A budget, not a poll:
// a passing run still resolves on the first matching render. Tests here chain up to three waits,
// so the per-test timeout is raised past their sum: a slow wait then fails as itself, with its DOM
// dump, instead of as "Test timed out" naming only the it().
// Module top level, as scripts/qa/*.test.ts do: set before this file's tests are collected.
vi.setConfig({ testTimeout: 30_000 });
const { asyncUtilTimeout: DEFAULT_ASYNC_TIMEOUT } = getConfig();
beforeAll(() => {
  configure({ asyncUtilTimeout: 8_000 });
});
afterAll(() => {
  configure({ asyncUtilTimeout: DEFAULT_ASYNC_TIMEOUT });
  vi.resetConfig();
});

beforeEach(async () => {
  prints.data = [];
  mockSupabase.auth.getSession.mockResolvedValue({
    data: { session: { user: { id: 'u-1', is_anonymous: false } } },
    error: null,
  });
  mocks.schedule = {
    trials: [trial],
    trialClasses: {
      'trial-1': [
        scheduleClass('class-released', 'Novice', '2026-10-10T21:00:00Z'),
        scheduleClass('class-open', 'Open'),
      ],
    },
    hasConfirmedSnapshot: true,
    readFailed: false,
    readPending: false,
    retry: vi.fn(),
  };
  await replicatedClassesTable.clearCache();
  await replicatedEntriesTable.clearCache();
  await replicatedEntriesTable.batchSet(
    ['class-released', 'class-open'].map(classId => ({
      id: `e-${classId}`,
      showId: 'show-1',
      classId,
      dogId: `dog-${classId}`,
      armband: '101',
      entryStatus: 'confirmed',
      checkInStatus: 'checked-in',
      isScored: true,
      resultStatus: 'qualified',
    })) as never
  );
  signInReplicatedTable(replicatedEntriesTable, 'user-test');
  await replicatedEntriesTable.updateSyncMetadata(
    { lastIncrementalSyncAt: Date.now(), totalRows: 2 },
    { scopeValue: 'show-1', scopeSyncedBy: 'user-test' }
  );
  await replicatedClassesTable.batchSet([
    {
      id: 'class-released',
      trialId: 'trial-1',
      element: 'Containers',
      level: 'Novice',
      classStatus: 'Completed',
      startTime: '09:00',
      resultsReleasedAt: '2026-10-10T16:00:00Z',
      results_released_at: '2026-10-10T16:00:00Z',
      resultsVerifiedAt: '2026-10-10T15:00:00Z',
      resultsVerifiedBy: 'u-1',
    },
    {
      id: 'class-open',
      trialId: 'trial-1',
      element: 'Containers',
      level: 'Open',
      classStatus: 'Completed',
      startTime: '10:00',
      resultsReleasedAt: null,
      results_released_at: null,
      resultsVerifiedAt: '2026-10-10T15:00:00Z',
      resultsVerifiedBy: 'u-1',
    },
  ] as never);
});

/** Show Desk's own paperwork read, handed to the results provider as ShowDeskPanel does. */
function DeskResults({ children }: { children: React.ReactNode }) {
  const trials = (mocks.schedule.trials as SyncableTrial[]).map(trial => ({
    id: trial.id,
    trialDate: trial.trialDate,
  }));
  const paperwork = useShowClassPaperwork({
    showId: 'show-1',
    trials,
    entries: [],
    returnTo: '/shows/show-1',
  });
  return (
    <FocusedClassResultsDataProvider showId="show-1" paperwork={paperwork}>
      {children}
    </FocusedClassResultsDataProvider>
  );
}

function renderClass() {
  return render(
    <DeskResults>
      <FocusedClassResults
        showId="show-1"
        classId="class-open"
        className="Containers Open"
        timeZone="America/New_York"
        canPrintResults
        onPrint={vi.fn()}
      />
    </DeskResults>
  );
}

describe('Show Desk finished class on the real replicated rows (MYK9-2693)', () => {
  it('shows an offline Fix (Q to NQ) without any manual invalidation', async () => {
    renderClass();
    await waitFor(() => expect(screen.getByText('Q')).toBeInTheDocument());

    await replicatedEntriesTable.updateEntry('e-class-open', { resultStatus: 'nq' } as never);

    await waitFor(() => expect(screen.getByText('NQ')).toBeInTheDocument());
    expect(screen.queryByText('Q')).not.toBeInTheDocument();
  });

  it('holds the post until a correction reaches the server, and an upload ack releases it', async () => {
    renderClass();
    const post = () => screen.getByRole('button', { name: 'Post and print results' });
    await waitFor(() => expect(post()).toBeEnabled());

    await replicatedEntriesTable.updateEntry('e-class-open', { resultStatus: 'nq' } as never);
    await waitFor(() => expect(post()).toBeDisabled());

    await replicatedEntriesTable.markAsSynced('e-class-open');
    await waitFor(() => expect(post()).toBeEnabled());
  });

  it('reads a posted class as posted from the replica, offering only a reprint', async () => {
    render(
      <DeskResults>
        <FocusedClassResults
          showId="show-1"
          classId="class-released"
          className="Containers Novice"
          timeZone="America/New_York"
          canPrintResults
          onPrint={vi.fn()}
        />
      </DeskResults>
    );
    expect(await screen.findByRole('button', { name: 'Print results' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: /Post/ })).toBeNull();
  });
});
