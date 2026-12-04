/**
 * MYK9-2693: Show Desk's finished class against the REAL replicated classes and entries tables
 * (fake-indexeddb) and the REAL class read (moved here from the Results tab's own test when the
 * Results class table went away, MYK9-2693 PR 3b). It pins the offline-first guarantee on Show Desk:
 * a Fix written to the replica reaches the scores without a reload, the post waits for that
 * correction to reach the server, and a class row this device has not synced holds the check.
 */
import type React from 'react';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import { useSecretaryShowEntriesQuery } from '@/hooks/queries/useEntriesDatabase';
import { configure, getConfig } from '@testing-library/react';

import { render, screen, waitFor } from '@/test/utils/testUtils';
import { mockSupabase } from '@/test/mocks/supabase';
import { replicatedClassesTable, replicatedEntriesTable } from '@/services/replication';
import type { SyncableTrial, SyncableTrialClass } from '@/store/trial-store-types';
import { FocusedClassResults } from './FocusedClassResults';
import { FocusedClassResultsDataProvider } from './FocusedClassResultsData';
import { useShowClassPaperwork } from './useShowClassPaperwork';
import { useFocusedClassResults } from './useFocusedClassResults';
import { getClassesByTrialId } from '@/services/database/classes';
import { getEntriesForShow } from '@/services/database/entries/secretary';
import { buildReportPaperworkDescriptor } from './buildReportPaperworkDescriptor';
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

const NO_ENTRIES: never[] = [];

/** Show Desk's own paperwork read, handed to the results provider as ShowDeskPanel does. */
function DeskResults({ children }: { children: React.ReactNode }) {
  const trials = (mocks.schedule.trials as SyncableTrial[]).map(trial => ({
    id: trial.id,
    trialDate: trial.trialDate,
  }));
  const paperwork = useShowClassPaperwork({
    showId: 'show-1',
    trials,
    entries: useSecretaryShowEntriesQuery('show-1', true).data ?? NO_ENTRIES,
    returnTo: '/shows/show-1',
  });
  return (
    <FocusedClassResultsDataProvider showId="show-1" paperwork={paperwork}>
      {children}
    </FocusedClassResultsDataProvider>
  );
}

function renderClass(classId = 'class-open', queryClient?: QueryClient) {
  return render(
    <DeskResults>
      <FocusedClassResults
        showId="show-1"
        classId={classId}
        className={classId === 'class-open' ? 'Containers Open' : 'Containers Novice'}
        timeZone="America/New_York"
        canPrintResults
        onPrint={vi.fn()}
      />
    </DeskResults>,
    queryClient ? { queryClient } : undefined
  );
}

/** What an ordinary class sync does when the server's check is gone: a clean write of the row. */
async function downloadClassWithoutCheck(classId: string) {
  const row = await replicatedClassesTable.get(classId);
  await replicatedClassesTable.set(
    classId,
    { ...row!, resultsVerifiedAt: null, resultsVerifiedBy: null },
    false
  );
}

const POST = { name: 'Post and print results' };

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

/** The class's phase, read through the same hook the bar uses, so the print step shows too. */
function PhaseProbe({ classId }: { classId: string }) {
  const { row } = useFocusedClassResults('show-1', classId);
  return <output data-testid="phase">{row?.phase ?? 'none'}</output>;
}

describe('Show Desk finished class follows the replica (MYK9-1031)', () => {
  it('a check recorded in the replica shows who checked, and removing it brings the one-tap Post back', async () => {
    renderClass();
    await waitFor(() => expect(screen.getByRole('button', POST)).toBeEnabled());
    expect(screen.getByText(/Scores checked by you/)).toBeInTheDocument();

    await downloadClassWithoutCheck('class-open');

    await waitFor(() =>
      expect(screen.queryByText(/Scores checked by you/)).not.toBeInTheDocument()
    );
    expect(screen.getByText("Do the scores match the judge's sheets?")).toBeInTheDocument();
    expect(screen.getByRole('button', POST)).toBeEnabled();
  });

  it('keeps verification reachable after posting: posted and unchecked offers Confirm scores, not a second Post', async () => {
    await downloadClassWithoutCheck('class-released');
    renderClass('class-released');

    expect(await screen.findByRole('button', { name: 'Confirm scores' })).toBeInTheDocument();
    expect(await screen.findByText(/scores changed since they were checked/)).toBeInTheDocument();
    expect(screen.queryByRole('button', POST)).not.toBeInTheDocument();
  });

  it('re-reads the replica on return within the cache window', async () => {
    // One client across both mounts: the cached read is still inside its stale window.
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: Number.POSITIVE_INFINITY } },
    });
    const first = renderClass('class-open', client);
    await waitFor(() => expect(screen.getByText('Q')).toBeInTheDocument());
    first.unmount();

    await replicatedEntriesTable.updateEntry('e-class-open', { resultStatus: 'nq' } as never);
    renderClass('class-open', client);

    await waitFor(() => expect(screen.getByText('NQ')).toBeInTheDocument());
  });

  it('a print confirmed against the old score stops counting as current after the fix', async () => {
    // Confirm both sheets against the Q the replica holds now, built from the same real reads.
    const classes = ((await getClassesByTrialId('trial-1')).data ?? []) as never[];
    const entries = ((await getEntriesForShow('show-1')).data ?? []) as never[];
    prints.data = (['results-sheet', 'result-labels'] as const).map(reportId => {
      const descriptor = buildReportPaperworkDescriptor({
        assignedJudges: [],
        reportId,
        scope: { kind: 'class', showId: 'show-1', trialId: 'trial-1', classId: 'class-released' },
        classes,
        entries,
      })!;
      return {
        id: `print-${reportId}`,
        reportId,
        scopeKind: 'class',
        classId: 'class-released',
        trialId: 'trial-1',
        coverage: descriptor.coverage,
        fingerprint: descriptor.fingerprint,
        printedAt: '2026-10-10T17:00:00Z',
        printedByName: 'Sec',
      };
    });
    render(
      <DeskResults>
        <PhaseProbe classId="class-released" />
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
    await waitFor(() => expect(screen.getByTestId('phase')).toHaveTextContent('done'));

    await replicatedEntriesTable.updateEntry('e-class-released', { resultStatus: 'nq' } as never);

    // Both together: the phase can drop while the re-read is in flight, before the NQ renders.
    await waitFor(() => {
      expect(screen.getByText('NQ')).toBeInTheDocument();
      expect(screen.getByTestId('phase')).toHaveTextContent('released');
    });
  });
});

describe('Show Desk finished class with a class row this device has not synced (MYK9-1113)', () => {
  /** The class has no check yet; the one-tap Post is ready to click. */
  async function renderUnchecked() {
    await downloadClassWithoutCheck('class-open');
    renderClass();
    await waitFor(() => expect(screen.getByRole('button', POST)).toBeEnabled());
  }

  /** What the server holds when this device's edit loses: the check is there, the row is not clean. */
  async function conflictClass(classId: string) {
    await replicatedClassesTable.updateClass(classId, { classStatus: 'Completed' });
    const row = (await replicatedClassesTable.getReplicatedRow(classId))!;
    await replicatedClassesTable.markConflict(classId, {
      tableName: 'classes',
      rowId: classId,
      fields: ['classStatus'],
      localData: row.data,
      remoteData: {
        ...row.data,
        resultsVerifiedAt: '2026-10-10T15:00:00Z',
        resultsVerifiedBy: 'u-1',
      },
      baseData: row.data,
      baseVersion: row.version,
      localVersion: row.version,
      remoteServerVersion: 9,
      detectedAt: Date.now(),
    });
  }

  it('says a queued class change must sync first, and unlocks when it syncs', async () => {
    await renderUnchecked();

    await replicatedClassesTable.updateClass('class-open', { classStatus: 'Completed' });

    await waitFor(() => expect(screen.getByRole('button', POST)).toBeDisabled());
    expect(screen.getByText(/Waiting for this class.s changes to be sent/)).toBeInTheDocument();

    // The upload is acknowledged, then an ordinary class sync brings the server's check down.
    await replicatedClassesTable.markAsSynced('class-open');
    const row = (await replicatedClassesTable.get('class-open'))!;
    await replicatedClassesTable.set(
      'class-open',
      { ...row, resultsVerifiedAt: '2026-10-10T15:00:00Z', resultsVerifiedBy: 'u-1' },
      false
    );

    await waitFor(() => expect(screen.getByText(/Scores checked by you/)).toBeInTheDocument());
    expect(screen.getByRole('button', POST)).toBeEnabled();
  });

  it('recovers from waiting when the queue empties without a table notice (Take theirs discard, upload ack)', async () => {
    await renderUnchecked();
    // Some transitions empty this class's queue without notifying the classes table: Take
    // theirs discards the queued write after its replace has notified; an upload ack marks
    // the row synced with a raw write. Hold "unsynced" through one real notice, then clear
    // it silently, which is exactly what the hook sees in those cases.
    let unsynced = true;
    const spy = vi
      .spyOn(replicatedClassesTable, 'hasUnsyncedLocalWork')
      .mockImplementation(async () => unsynced);
    try {
      const row = (await replicatedClassesTable.get('class-open'))!;
      await replicatedClassesTable.set('class-open', { ...row }, false);
      await waitFor(() => expect(screen.getByRole('button', POST)).toBeDisabled());
      expect(screen.getByText(/Waiting for this class.s changes to be sent/)).toBeInTheDocument();

      // Let every notice from that write drain (leading and trailing debounce edges), so
      // nothing table-driven is left to re-read for us.
      await new Promise(resolve => setTimeout(resolve, 500));
      expect(screen.getByRole('button', POST)).toBeDisabled();
      unsynced = false;

      await waitFor(() => expect(screen.getByRole('button', POST)).toBeEnabled(), {
        timeout: 4_000,
      });
      expect(
        screen.queryByText(/Waiting for this class.s changes to be sent/)
      ).not.toBeInTheDocument();
    } finally {
      spy.mockRestore();
    }
  });

  it('names an unresolved conflict and points at the Keep the other change / Keep my change choice, then unlocks once resolved', async () => {
    await renderUnchecked();

    await conflictClass('class-open');

    expect(await screen.findByText(/changed somewhere else/)).toBeInTheDocument();
    expect(screen.getByRole('button', POST)).toBeDisabled();
    expect(screen.getByText(/Keep the other change" or "Keep my change/)).toBeInTheDocument();
    // A dismissed notice is not a dead end: the copy points at the header's button.
    expect(
      screen.getByText(
        /If you closed the notice, scroll to the top of the page and press the amber button/
      )
    ).toBeInTheDocument();

    // Keep the other change: the server's row, check included, replaces the local one.
    await replicatedClassesTable.resolveReplicationConflict('class-open', 'take-remote');

    await waitFor(() => expect(screen.getByText(/Scores checked by you/)).toBeInTheDocument());
    expect(screen.getByRole('button', POST)).toBeEnabled();
    expect(screen.queryByText(/changed somewhere else/)).not.toBeInTheDocument();
  });
});
