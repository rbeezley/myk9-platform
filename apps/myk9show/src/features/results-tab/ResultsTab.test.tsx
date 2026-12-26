import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Route, Routes, useLocation } from 'react-router-dom';

import { render, screen, within } from '@/test/utils/testUtils';
import type { SecretaryCockpitPaperwork } from '@/features/show-map/cockpit/secretaryCockpitTypes';
import type { SecretaryEntry } from '@/services/database/entries';
import type { SyncableTrial, SyncableTrialClass } from '@/store/trial-store-types';
import { useTrialStore } from '@/store/trialStore';
import { buildResultsClassRows } from './buildResultsClassRows';
import ResultsTab from './ResultsTab';
import type { ResultsTabReadState } from './useResultsTabData';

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

const level = (id: string, name: string, startTime: string): SyncableTrialClass =>
  ({
    id,
    element: 'Containers',
    level: name,
    section: '',
    judgeId: 'j1',
    judgeName: 'Pat Judge',
    startTime,
    status: 'Completed',
    entries: 0,
    ...SYNC,
  }) as SyncableTrialClass;

const entry = (id: string, classId: string, fields: Record<string, unknown> = {}) =>
  ({
    id,
    class_id: classId,
    entry_status: 'confirmed',
    check_in_status: 'checked-in',
    is_scored: true,
    result_status: 'qualified',
    armband: '101',
    final_placement: 1,
    search_time_seconds: 61.25,
    total_faults: 0,
    dog: { id: `d-${id}`, name: 'Ranger', call_name: 'Rex' },
    handler: 'Jane Doe',
    handler_person: null,
    results_line: `${id}|line`,
    ...fields,
  }) as unknown as SecretaryEntry;

const printed = (reportId: string): SecretaryCockpitPaperwork => ({
  reportId,
  label: reportId,
  state: 'current',
});
const unprinted = (reportId: string): SecretaryCockpitPaperwork => ({
  reportId,
  label: reportId,
  state: 'unconfirmed',
  printHref: `/shows/show-1/reports?report=${reportId}`,
});

/** `dayOver` finishes the judge's last class; `doneSigned: false` leaves Advanced un-initialed. */
const CHECKED = { at: '2026-10-10T15:45:00Z', by: 'auth-me' };

/** `checked: false` leaves Novice at Needs checking; `releasedChecked: false` un-checks Open. */
function buildRows({
  dayOver = false,
  doneSigned = true,
  readyStatus = 'Completed',
  checked = true,
  releasedChecked = true,
} = {}) {
  return buildResultsClassRows({
    trials: [trial],
    trialClasses: {
      'trial-1': [
        { ...level('class-ready', 'Novice', '08:00'), status: readyStatus } as SyncableTrialClass,
        level('class-released', 'Open', '09:00'),
        {
          ...level('class-done', 'Advanced', '10:00'),
          judgeSignedOffAt: doneSigned ? '2026-10-10T21:00:00Z' : null,
        },
        {
          ...level('class-ring', 'Excellent', '11:00'),
          status: dayOver ? 'Completed' : 'In Progress',
        } as SyncableTrialClass,
      ],
    },
    verifiedByClassId: new Map([
      ['class-ready', checked ? CHECKED : { at: null, by: null }],
      ['class-released', releasedChecked ? CHECKED : { at: null, by: null }],
      ['class-done', CHECKED],
      ['class-ring', { at: null, by: null }],
    ]),
    releasedAtByClassId: new Map<string, string | null>([
      ['class-ready', null],
      ['class-ring', null],
      ['class-released', '2026-10-10T16:00:00Z'],
      ['class-done', '2026-10-10T16:00:00Z'],
    ]),
    paperworkByClassId: new Map([
      ['class-released', [unprinted('results-sheet'), unprinted('result-labels')]],
      ['class-done', [printed('results-sheet'), printed('result-labels')]],
      ['class-ready', [unprinted('results-sheet'), unprinted('result-labels')]],
    ]),
    entries: [
      entry('e-ready', 'class-ready'),
      entry('e-released', 'class-released'),
      entry('e-done', 'class-done'),
      entry('e-ring-1', 'class-ring'),
      dayOver
        ? entry('e-ring-2', 'class-ring')
        : entry('e-ring-2', 'class-ring', { is_scored: false, result_status: 'pending' }),
    ],
  });
}

const hook = vi.hoisted(() => ({
  value: {
    rows: [] as ReturnType<typeof buildRows>,
    entries: [],
    trials: [] as SyncableTrial[],
    readState: 'ready' as ResultsTabReadState,
    isNationals: false,
    rankingKeyState: 'ready' as const,
    refreshFailed: false,
    paperworkAvailable: true,
    // Read and published; an unread status recommends no step.
    showStatus: 'published',
    retry: vi.fn(),
  },
}));
// Nothing waits in this device's queue.
vi.mock('./useClassUnsyncedScores', async importOriginal => ({
  ...(await importOriginal<typeof import('./useClassUnsyncedScores')>()),
  classHasUnsyncedScores: vi.fn(async () => false),
}));
beforeEach(() => {
  useTrialStore.setState({
    trialsHasConfirmedSnapshot: true,
    trialClassesHasConfirmedSnapshot: true,
  });
});
// The incident log, read and empty: an unread one recommends no step at all.
vi.mock('./useFinishIncidents', () => ({
  useFinishIncidents: () => ({
    status: 'read' as const,
    summary: { reportableCount: 0, urgentCount: 0 },
  }),
}));
// Read and empty: nothing sent yet, which is not the same as records that could not be read.
vi.mock('@/hooks/mutations/useResultSubmission', async importOriginal => ({
  ...(await importOriginal<typeof import('@/hooks/mutations/useResultSubmission')>()),
  useResultSubmissions: () => ({
    data: [],
    isSuccess: true,
    isRefetchError: false,
    fetchStatus: 'idle',
  }),
}));
vi.mock('@/hooks/queries/useAKCSubmissionData', () => ({
  useAKCSubmissionData: () => ({
    data: {},
    isSuccess: true,
    isRefetchError: false,
    fetchStatus: 'idle',
  }),
}));
vi.mock('@/pages/secretary/ResultsSubmissionPage/akcPreflight', () => ({
  checkAKCSubmission: () => ({ blockedMessage: null }),
}));
vi.mock('@/pages/secretary/ResultsSubmissionPage/useShowClubIsTest', () => ({
  useShowClubIsTest: () => ({ isTestClub: false, isPending: false, isOrdinaryClub: true }),
}));
vi.mock('./useResultsTabData', () => ({ useResultsTabData: () => hook.value }));

vi.mock('@/hooks/useShowManageScope', () => ({
  useShowManageScope: () => ({ status: 'resolved', canManage: true, canOperate: true }),
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'auth-me' } }) }));
const recordSignOff = vi.hoisted(() => vi.fn());
const clearSignOff = vi.hoisted(() => vi.fn());
vi.mock('@/features/show-map/useJudgeSignOffMutations', () => ({
  useJudgeSignOffMutations: () => ({ recordSignOff, clearSignOff, isPending: false }),
}));
vi.mock('@/hooks/useMediaQuery', () => ({ useMediaQuery: () => false }));

/** Where a redirect lands: the pathname, query and fragment as a plain string. */
function LocationProbe() {
  const location = useLocation();
  return (
    <output data-testid="location">{`${location.pathname}${location.search}${location.hash}`}</output>
  );
}

function renderAt(search = '') {
  return render(
    <Routes>
      <Route
        path="/shows/:id/results"
        element={
          <>
            <ResultsTab />
            <LocationProbe />
          </>
        }
      />
      <Route path="/shows/:id" element={<LocationProbe />} />
    </Routes>,
    { initialRoute: `/shows/show-1/results${search}` }
  );
}

beforeEach(() => {
  recordSignOff.mockReset();
  clearSignOff.mockReset();
  hook.value = {
    rows: buildRows(),
    entries: [],
    trials: [trial],
    readState: 'ready',
    isNationals: false,
    rankingKeyState: 'ready' as const,
    refreshFailed: false,
    paperworkAvailable: true,
    showStatus: 'published',
    retry: vi.fn(),
  };
});

describe('ResultsTab Finish page', () => {
  it('does not read an unreadable score list as nothing needing the secretary', () => {
    hook.value = { ...hook.value, rows: [], readState: 'unavailable' };
    renderAt();

    expect(screen.getByText("Couldn't load the scores")).toBeInTheDocument();
    expect(screen.queryByText('Nothing needs you right now.')).not.toBeInTheDocument();
  });

  it('keeps the Finish page and shows a warning when only a background refresh failed', () => {
    hook.value = { ...hook.value, refreshFailed: true };
    renderAt();

    expect(screen.getByText("Couldn't refresh the scores")).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Finish', level: 1 })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Finish the show' })).toBeInTheDocument();
  });

  it('points at Submit and Close once every class is released and initialed', () => {
    const initialed = buildRows({ dayOver: true }).map(row => ({
      ...row,
      judgeSignedOffAt: '2026-10-10T21:00:00Z',
      releasedAt: row.releasedAt ?? '2026-10-10T16:00:00Z',
      // Every class released, printed and initialed: the phase a finished class settles in.
      phase: 'done' as const,
    }));
    hook.value = { ...hook.value, rows: initialed };
    renderAt();

    const finish = within(screen.getByRole('region', { name: 'Finish the show' }));
    expect(finish.getByText("Judge's initials collected")).toBeInTheDocument();
    expect(finish.getByText('Every class is posted')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Send results to AKC/ })).toHaveAttribute(
      'href',
      '/shows/show-1/results?step=submit'
    );
    expect(screen.getByRole('link', { name: /Close the show/ })).toHaveAttribute(
      'href',
      '/shows/show-1/results?step=close'
    );
  });

  it('an all-absent Completed class owes the sign-off: the Finish list links to the judge-day rows and the banner waits', () => {
    const build = (judgeSignedOffAt: string | null) =>
      buildResultsClassRows({
        trials: [trial],
        trialClasses: {
          'trial-1': [{ ...level('c1', 'Novice', '08:00'), judgeSignedOffAt }],
        },
        releasedAtByClassId: new Map([['c1', null]]),
        paperworkByClassId: new Map(),
        entries: [entry('e1', 'c1', { entry_status: 'absent' })],
      });

    hook.value = { ...hook.value, rows: build(null) };
    const first = renderAt();
    // MYK9-2693: the Finish list's initials line opens the judge-day rows, where they are recorded.
    expect(screen.getByRole('link', { name: '1 judge day needs initials' })).toHaveAttribute(
      'href',
      '/shows/show-1/results#judge-days'
    );
    first.unmount();

    hook.value = { ...hook.value, rows: build('2026-10-10T21:00:00Z') };
    renderAt();
    expect(screen.getByText("Judge's initials collected")).toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: '1 judge day needs initials' })
    ).not.toBeInTheDocument();
  });

  it('holds the banner back while a class holding only unaccepted entries is still to run', () => {
    hook.value = {
      ...hook.value,
      rows: buildResultsClassRows({
        trials: [trial],
        trialClasses: {
          'trial-1': [
            { ...level('c1', 'Novice', '08:00'), judgeSignedOffAt: '2026-10-10T21:00:00Z' },
            { ...level('c2', 'Open', '13:00'), status: 'Scheduled' } as SyncableTrialClass,
          ],
        },
        releasedAtByClassId: new Map([
          ['c1', '2026-10-10T16:00:00Z'],
          ['c2', null],
        ]),
        paperworkByClassId: new Map(),
        entries: [
          entry('e1', 'c1'),
          entry('e2', 'c2', {
            entry_status: 'pending',
            is_scored: false,
            result_status: 'pending',
          }),
        ],
      }),
    };
    renderAt();

    expect(screen.queryByText("Judge's initials collected")).not.toBeInTheDocument();
  });

  it('holds the banner back when a released, signed class has been reopened by a late entry', () => {
    const rows = buildResultsClassRows({
      trials: [trial],
      trialClasses: {
        'trial-1': [
          { ...level('c1', 'Novice', '08:00'), judgeSignedOffAt: '2026-10-10T21:00:00Z' },
        ],
      },
      releasedAtByClassId: new Map([['c1', '2026-10-10T16:00:00Z']]),
      paperworkByClassId: new Map(),
      // The class was complete when released and signed; a new entry arrived unscored.
      entries: [
        entry('e1', 'c1'),
        entry('e2', 'c1', { is_scored: false, result_status: 'pending' }),
      ],
    });
    expect(rows[0]).toMatchObject({ phase: 'in-ring' });
    hook.value = { ...hook.value, rows };
    renderAt();

    expect(screen.queryByText("Judge's initials collected")).not.toBeInTheDocument();
  });

  it('holds the banner back while a released class still waits for the judge', () => {
    hook.value = {
      ...hook.value,
      rows: buildRows().filter(row => row.id === 'class-released' || row.id === 'class-done'),
    };
    renderAt();

    expect(screen.queryByText("Judge's initials collected")).not.toBeInTheDocument();
  });
});

const judgeDays = () => screen.getByRole('region', { name: /^Judge (initials|signatures)$/ });

/** Unfolds the classes behind each judge's day, from the day's status line. */
async function openClasses(user: ReturnType<typeof renderAt>['user']) {
  for (const toggle of screen.queryAllByRole('button', { name: / classes$/, expanded: false })) {
    await user.click(toggle);
  }
}

describe('ResultsTab judge sign-off: classes not marked complete', () => {
  it('shows the class as "Mark complete first" with the link, and still records the others', () => {
    hook.value = { ...hook.value, rows: buildRows({ dayOver: true, readyStatus: 'In Progress' }) };
    renderAt();

    const section = judgeDays();
    expect(
      within(section).getByRole('link', { name: 'Mark complete first: Containers Novice' })
    ).toHaveAttribute('href', '/shows/show-1?focus=class-ready');
    // The classes that can be recorded still can: only the one needing completion is held back.
    expect(
      within(section).getByRole('button', { name: /^(Already printed\? )?Record initials/ })
    ).toBeEnabled();
  });

  it('with only the unfinished-status class left to record, says why there is nothing to press', () => {
    const rows = buildRows({ dayOver: true, readyStatus: 'In Progress' }).filter(
      row => row.id === 'class-ready'
    );
    hook.value = { ...hook.value, rows };
    renderAt();

    const section = judgeDays();
    expect(
      within(section).getByRole('button', { name: /^(Already printed\? )?Record initials/ })
    ).toBeDisabled();
    expect(within(section).getByText('Mark each class complete first.')).toBeInTheDocument();
    expect(within(section).getByRole('link', { name: /Mark complete first/ })).toBeInTheDocument();
  });
});

describe('ResultsTab judge sign-off: a day across trials', () => {
  const trial2 = { ...trial, id: 'trial-2', trialNumber: '2' } as SyncableTrial;
  const crossTrialRows = () =>
    buildResultsClassRows({
      trials: [trial, trial2],
      trialClasses: {
        'trial-1': [
          { ...level('c1', 'Novice', '08:00'), judgeSignedOffAt: '2026-10-10T21:00:00Z' },
        ],
        'trial-2': [
          { ...level('c2', 'Novice', '08:00'), judgeSignedOffAt: '2026-10-10T21:00:00Z' },
        ],
      },
      releasedAtByClassId: new Map([
        ['c1', '2026-10-10T16:00:00Z'],
        ['c2', '2026-10-10T16:00:00Z'],
      ]),
      paperworkByClassId: new Map(),
      entries: [entry('e1', 'c1'), entry('e2', 'c2')],
    });

  it('says which trial each class is, in the row and in the Undo label', async () => {
    hook.value = { ...hook.value, rows: crossTrialRows(), trials: [trial, trial2] };
    const { user } = renderAt();
    await openClasses(user);

    const section = judgeDays();
    expect(within(section).getByText(/Trial 1/)).toBeInTheDocument();
    expect(within(section).getByText(/Trial 2/)).toBeInTheDocument();
    const undoTwo = within(section).getByRole('button', {
      name: 'Undo initials: Containers Novice, Trial 2',
    });
    expect(
      within(section).getByRole('button', { name: 'Undo initials: Containers Novice, Trial 1' })
    ).toBeInTheDocument();
    await user.click(undoTwo);
    expect(clearSignOff).toHaveBeenCalledWith({ classIds: ['c2'], registryId: 'AKC' });
  });

  it('stays quiet when the whole day is in one trial', async () => {
    const { user } = renderAt();
    await openClasses(user);
    expect(
      screen.getByRole('button', { name: 'Undo initials: Containers Advanced' })
    ).toBeVisible();

    expect(within(judgeDays()).queryByText(/Trial 1/)).not.toBeInTheDocument();
  });
});

describe('ResultsTab judge sign-off', () => {
  it("offers the judge's results so far, and no initials, while the judge still has a class to run", async () => {
    const { user } = renderAt();
    await openClasses(user);

    const section = judgeDays();
    expect(within(section).getByText('3 of 4 classes done')).toBeInTheDocument();
    expect(
      within(section).getByRole('button', { name: /^Print results so far: Pat Judge/ })
    ).toBeInTheDocument();
    expect(
      within(section).queryByRole('button', { name: /Record initials/ })
    ).not.toBeInTheDocument();
    const href = within(section)
      .getByRole('link', { name: /Print marked catalog/ })
      .getAttribute('href')!;
    expect(href).toContain('report=result-catalog');
    // MYK9-1036: one judge's day, never the trial or the show.
    expect(href).toContain('judgeId=j1');
    expect(href).toContain('day=2026-10-10');
    expect(href).not.toContain('trialId=');
    expect(href).not.toContain('classId=');
  });

  it('records the whole completed day at once, once the judge is done for the day', async () => {
    hook.value = { ...hook.value, rows: buildRows({ dayOver: true }) };
    const { user } = renderAt();

    const section = judgeDays();
    expect(
      within(section).getByRole('button', { name: /^Print for initials: Pat Judge/ })
    ).toBeInTheDocument();
    await user.click(
      within(section).getByRole('button', {
        name: /^(Already printed\? )?Record initials: Pat Judge/,
      })
    );
    expect(recordSignOff).toHaveBeenCalledWith({
      classIds: ['class-ready', 'class-released', 'class-ring'],
      registryId: 'AKC',
    });
  });

  it('records the initials of a class with no judge set, which has nothing to print', () => {
    const rows = buildRows({ dayOver: true }).map(row => ({
      ...row,
      judgeName: '',
      judgeId: '',
      // No judge: each class is a day of its own (the shared rule keys it by class).
      judgeDayKey: `class:${row.id}`,
    }));
    hook.value = { ...hook.value, rows };
    renderAt();

    const section = judgeDays();
    // MYK9-3249: one class with no judge is named once, with "Judge not set" and its status.
    expect(within(section).getAllByText(/^Judge not set/).length).toBeGreaterThan(0);
    expect(
      within(section).getAllByRole('link', { name: /^Set judge: Containers \w+, Trial 1/ }).length
    ).toBeGreaterThan(0);
    expect(
      within(section).getAllByRole('button', {
        name: /^(Already printed\? )?Record initials: Containers \w+, Trial 1, \w{3}, Oct 10$/,
      }).length
    ).toBeGreaterThan(0);
    expect(within(section).queryByRole('button', { name: /^Print results/ })).toBeNull();
  });

  it('undoes one class at a time', async () => {
    hook.value = { ...hook.value, rows: buildRows({ dayOver: true }) };
    const { user } = renderAt();

    await openClasses(user);
    await user.click(screen.getByRole('button', { name: 'Undo initials: Containers Advanced' }));
    expect(clearSignOff).toHaveBeenCalledWith({ classIds: ['class-done'], registryId: 'AKC' });
  });

  it('offers to record the initials once the day is over and a class has none', () => {
    hook.value = { ...hook.value, rows: buildRows({ dayOver: true, doneSigned: false }) };
    renderAt();

    expect(
      within(judgeDays()).getByRole('button', {
        name: /^(Already printed\? )?Record initials: Pat Judge/,
      })
    ).toBeEnabled();
  });
});

describe('ResultsTab Submit and Close', () => {
  it('shows Submit and Close once, and offers no visibility settings (MYK9-2709)', () => {
    renderAt();

    expect(screen.getByRole('link', { name: /Send results to AKC/ })).toHaveAttribute(
      'href',
      '/shows/show-1/results?step=submit'
    );
    expect(screen.getByRole('link', { name: /Close the show/ })).toHaveAttribute(
      'href',
      '/shows/show-1/results?step=close'
    );
    expect(screen.getByRole('region', { name: 'Finish the show' })).toBeInTheDocument();

    expect(screen.getAllByRole('link', { name: /Send results to/ })).toHaveLength(1);
    expect(screen.getAllByRole('link', { name: /Close the show/ })).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'More' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Visibility settings/)).not.toBeInTheDocument();
  });
});

/** MYK9-2693: Finish lists no classes, so a link that names one lands where that work lives. */
describe('ResultsTab sends class work to Show Desk', () => {
  const landed = () => {
    const url = new URL(screen.getByTestId('location').textContent ?? '', 'http://desk.test');
    return { path: url.pathname, hash: url.hash, params: url.searchParams };
  };

  it('a ?classId= link lands on Show Desk, on that class and its day', () => {
    renderAt('?classId=class-ready');

    const { path, params } = landed();
    expect(path).toBe('/shows/show-1');
    expect(params.get('day')).toBe('2026-10-10');
    expect(params.get('focus')).toBe('class-ready');
    expect(screen.queryByRole('heading', { name: 'Finish', level: 1 })).not.toBeInTheDocument();
  });

  it('an old status-filtered class link still lands on Show Desk', () => {
    renderAt('?status=all&classId=class-ring');

    const { path, params } = landed();
    expect(path).toBe('/shows/show-1');
    expect(params.get('focus')).toBe('class-ring');
  });

  it('a ?classId= that is not in this show stays named, so Show Desk reports it unavailable', () => {
    renderAt('?classId=class-elsewhere');

    const { path, params } = landed();
    expect(path).toBe('/shows/show-1');
    expect(params.get('focus')).toBe('class-elsewhere');
    expect(params.get('day')).toBeNull();
    expect(params.get('class')).toBeNull();
  });

  it('a Finish line that counts classes lands on Show Desk listing exactly those classes', () => {
    renderAt('?left=unreleased');

    const { path, params } = landed();
    expect(path).toBe('/shows/show-1');
    // Ready to post AND still in the ring: both are unreleased.
    expect(params.get('class')?.split(',').sort()).toEqual(['class-ready', 'class-ring']);
    expect(params.get('focus')).toBeNull();
  });

  it('the print line with one class opens Show Desk focused on it, on its day', () => {
    renderAt('?left=to-print');

    const { path, params } = landed();
    expect(path).toBe('/shows/show-1');
    expect(params.get('focus')).toBe('class-released');
    expect(params.get('day')).toBe('2026-10-10');
  });

  it('an old initials link lands on the judge-day rows', () => {
    hook.value = { ...hook.value, rows: buildRows({ dayOver: true, doneSigned: false }) };
    renderAt('?left=akc-judge-initials');

    const { path, hash } = landed();
    expect(path).toBe('/shows/show-1/results');
    expect(hash).toBe('#judge-days');
    expect(screen.getByRole('heading', { name: 'Finish', level: 1 })).toBeInTheDocument();
  });

  it('a Finish line that is now done stays on Finish, without the old query', () => {
    const allDone = buildRows({ dayOver: true }).map(row => ({
      ...row,
      judgeSignedOffAt: '2026-10-10T21:00:00Z',
      releasedAt: row.releasedAt ?? '2026-10-10T16:00:00Z',
      phase: 'done' as const,
    }));
    hook.value = { ...hook.value, rows: allDone };
    renderAt('?left=unreleased');

    expect(screen.getByTestId('location')).toHaveTextContent(/^\/shows\/show-1\/results$/);
    expect(screen.getByRole('heading', { name: 'Finish', level: 1 })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Finish the show' })).toBeInTheDocument();
  });

  it('waits for the read: nothing redirects while the scores are loading', () => {
    hook.value = { ...hook.value, rows: [], readState: 'loading' };
    renderAt('?classId=class-ready');

    expect(screen.getByTestId('location')).toHaveTextContent(
      '/shows/show-1/results?classId=class-ready'
    );
  });
});
