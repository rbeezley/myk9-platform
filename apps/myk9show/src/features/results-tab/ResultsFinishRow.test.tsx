import { fromAny } from '@total-typescript/shoehorn';
import type { ComponentProps } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { cleanup, screen, within } from '@testing-library/react';

import { getEntryListHref } from '@/components/entries/management/entryManagementViews';
import { buildFinishList } from '@/features/show-closeout/finishList';
import { calculateResultsRowsLeft } from '@/features/show-closeout/fromResultsRows';
import { FAILED_FLAGS, NO_FLAGS, readFlags } from '@/features/show-closeout/flaggedPullsTestUtils';
import type { CloseoutFlaggedPulls } from '@/features/show-closeout/useCloseoutFlaggedPulls';
import type { SecretaryEntry } from '@/services/database/entries';
import type { SyncableTrial } from '@/store/trial-store-types';
import { useTrialStore } from '@/store/trialStore';
import { render } from '@/test/utils/testUtils';
import type { ResultsClassRow } from './buildResultsClassRows';
import type { ResultsClassPhase } from './resultsNextAction';
import { FinishNextStep } from './FinishListLines';
import { ResultsFinishRow } from './ResultsFinishRow';

// Read and empty: nothing sent yet, which is not the same as records that could not be read.
vi.mock('@/hooks/mutations/useResultSubmission', async importOriginal => ({
  ...(await importOriginal<typeof import('@/hooks/mutations/useResultSubmission')>()),
  useResultSubmissions: () => ({
    data: sends.current,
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
const sends = vi.hoisted(() => ({ current: [] as object[] }));
beforeEach(() => {
  sends.current = [];
});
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

const sync = vi.hoisted(() => ({
  current: { queueSize: 2, queueKnown: true, refusedCount: 0, isOnline: false },
}));
vi.mock('@/hooks/useGlobalSyncStatus', () => ({
  useGlobalSyncStatus: () => sync.current,
}));

/** The flags `useCloseoutFlaggedPulls` hands the list, set per test. */
const flags: { current: CloseoutFlaggedPulls } = { current: NO_FLAGS };

const RELEASED = '2026-11-01T20:00:00Z';

const trialFor = (registryId?: string, id = 'trial-1') =>
  ({ id, showId: 'show-1', registryId }) as unknown as SyncableTrial;

function row(
  id: string,
  phase: ResultsClassPhase,
  overrides: Partial<ResultsClassRow> = {}
): ResultsClassRow {
  const cancelled = phase === 'cancelled';
  const noDogs = phase === 'no-dogs';
  const released = ['released', 'needs-initials', 'done'].includes(phase);
  return fromAny<ResultsClassRow, unknown>({
    id,
    trialId: 'trial-1',
    phase,
    expectedCount: noDogs || cancelled ? 0 : 4,
    scoredCount: noDogs || cancelled ? 0 : 4,
    releasedAt: released ? RELEASED : null,
    judgeSignedOffAt: phase === 'done' || phase === 'released' ? RELEASED : null,
    takesJudgeSignOff: !cancelled && !noDogs,
    signOffRecordable: phase === 'needs-initials',
    ...overrides,
  });
}

// A show with a cancelled class and a class with no dogs among the real ones.
const SHOW_ROWS = [
  row('open-1', 'ready-to-release'),
  row('open-2', 'ready-to-release'),
  row('to-print', 'released'),
  row('to-initial', 'needs-initials'),
  row('finished', 'done'),
  row('cancelled', 'cancelled'),
  row('empty', 'no-dogs'),
];

/** Stand-in judge rows: one block, plus each class's judge-day key as the page builds it. */
function judgeDaysFor(
  rows: ResultsClassRow[]
): ComponentProps<typeof ResultsFinishRow>['judgeDays'] {
  return {
    dayKeyByClassId: new Map(rows.map(item => [item.id, item.judgeDayKey])),
    rows: <button type="button">Judge day rows</button>,
  };
}

function renderList(
  rows: ResultsClassRow[],
  trials: SyncableTrial[],
  entries: SecretaryEntry[] = [],
  entriesReadable = true,
  judgeDays?: ComponentProps<typeof ResultsFinishRow>['judgeDays']
) {
  render(
    <ResultsFinishRow
      showId="show-1"
      trials={trials}
      rows={rows}
      entries={entries}
      entriesTrusted
      flaggedPulls={flags.current}
      entriesReadable={entriesReadable}
      judgeDays={judgeDays}
    />
  );
  return within(screen.getByRole('region', { name: 'Finish the show' }));
}

describe('ResultsFinishRow', () => {
  beforeEach(() => {
    flags.current = NO_FLAGS;
  });

  it('shows the counts of the one calculation, cancelled and empty classes left out', () => {
    const list = renderList(SHOW_ROWS, [trialFor('AKC')]);
    const left = calculateResultsRowsLeft(SHOW_ROWS, [trialFor('AKC')]);
    const line = (kind: string) => left.lines.find(candidate => candidate.kind === kind);

    expect(line('unreleased')?.count).toBe(2);
    expect(line('to-print')?.count).toBe(1);
    expect(line('judge-sign-off')?.count).toBe(1);
    expect(
      list.getByRole('link', { name: '2 classes: results not shown to exhibitors yet' })
    ).toBeInTheDocument();
    expect(list.getByRole('link', { name: '1 class with results to print' })).toBeInTheDocument();
    expect(list.getByRole('link', { name: "1 class needs judge's initials" })).toBeInTheDocument();
  });

  it('links each line to Show Desk, listing the classes it counted', () => {
    const list = renderList(SHOW_ROWS, [trialFor('AKC')]);

    expect(
      list.getByRole('link', { name: '2 classes: results not shown to exhibitors yet' })
    ).toHaveAttribute('href', '/shows/show-1?class=open-1%2Copen-2&focus=open-1');
    expect(list.getByRole('link', { name: '1 class with results to print' })).toHaveAttribute(
      'href',
      '/shows/show-1?class=to-print'
    );
    expect(list.getByRole('link', { name: "1 class needs judge's initials" })).toHaveAttribute(
      'href',
      '/shows/show-1/results#judge-days'
    );
    expect(list.getByRole('link', { name: 'Send results to AKC' })).toHaveAttribute(
      'href',
      '/shows/show-1/results?step=submit'
    );
    expect(list.getByRole('link', { name: 'Close the show' })).toHaveAttribute(
      'href',
      '/shows/show-1/results?step=close'
    );
  });

  it('shows the judge-day column while every judge is still judging, with nothing promoted for it', () => {
    const rows = [row('a', 'in-ring'), row('b', 'not-started')];

    const without = renderList(rows, [trialFor('AKC')]);
    expect(without.queryByText('Judge initials at end of day')).not.toBeInTheDocument();
    expect(without.queryByRole('button', { name: 'Judge day rows' })).not.toBeInTheDocument();
    cleanup();

    const list = renderList(rows, [trialFor('AKC')], [], true, judgeDaysFor(rows));
    // MYK9-3249: the column answers the initials step itself; its line is not listed again.
    expect(list.getByRole('button', { name: 'Judge day rows' })).toBeInTheDocument();
    expect(list.queryByText('Judge initials at end of day')).not.toBeInTheDocument();
    expect(list.queryByRole('link', { name: /initials/ })).not.toBeInTheDocument();
  });

  it('counts judge-days over the classes that open the step, not classes or judges still judging', () => {
    const rows = [
      row('ready-1', 'needs-initials', { judgeDayKey: 'judge:ready|2026-12-04' }),
      row('ready-2', 'needs-initials', { judgeDayKey: 'judge:ready|2026-12-04' }),
      row('judging', 'in-ring', { judgeDayKey: 'judge:busy|2026-12-04' }),
    ];
    const label = (classes: ResultsClassRow[], registryId: string) =>
      buildFinishList('show-1', calculateResultsRowsLeft(classes, [trialFor(registryId)]), {
        judgeDayKeys: new Map(classes.map(item => [item.id, item.judgeDayKey])),
      }).find(item => item.isJudgeSignOff)?.label;
    expect(label(rows, 'AKC')).toBe('1 judge day needs initials');

    const two = [
      row('x', 'needs-initials', { judgeDayKey: 'judge:a|d1' }),
      row('y', 'needs-initials', { judgeDayKey: 'judge:b|d1' }),
      row('z', 'needs-initials', { judgeDayKey: 'judge:a|d2' }),
    ];
    expect(label(two, 'UKC')).toBe('3 judge days need signature');
  });

  it('renders one judge-day block for a mixed-registry show, and the promoted step links to it', () => {
    const rows = [
      row('akc-1', 'needs-initials', { trialId: 'akc-trial', judgeDayKey: 'judge:a|d1' }),
      row('ukc-1', 'needs-initials', { trialId: 'ukc-trial', judgeDayKey: 'judge:b|d1' }),
    ];
    const list = renderList(
      rows,
      [trialFor('AKC', 'akc-trial'), trialFor('UKC', 'ukc-trial')],
      [],
      true,
      judgeDaysFor(rows)
    );
    // The first step is the promoted next step; the other registry's step is not listed again,
    // since the one judge-day column holds every registry's days.
    const akc = list.getByRole('link', { name: '1 judge day needs initials' });
    expect(akc).toHaveAttribute('href', '/shows/show-1/results#judge-days');
    expect(akc.closest('[data-next-step]')).not.toBeNull();
    expect(list.queryByRole('link', { name: '1 judge day needs signature' })).toBeNull();
    expect(list.getAllByRole('button', { name: 'Judge day rows' })).toHaveLength(1);
  });

  it('ticks a line with nothing left', () => {
    const list = renderList([row('a', 'done'), row('b', 'cancelled')], [trialFor('AKC')]);

    expect(list.getByText('Every class is posted')).toBeInTheDocument();
    expect(list.queryByText(/print/i)).not.toBeInTheDocument();
    expect(list.getByText("Judge's initials collected")).toBeInTheDocument();
    expect(list.getAllByLabelText('Done')).toHaveLength(2);
    expect(list.queryByRole('link', { name: /to release/ })).not.toBeInTheDocument();
  });

  it('never claims results are printed: with nothing waiting it says only what is known (MYK9-2961)', () => {
    for (const rows of [
      [row('a', 'ready-to-release'), row('b', 'not-started')],
      [row('a', 'done'), row('b', 'ready-to-release')],
      [row('a', 'needs-checking', { releasedAt: null })],
      [row('a', 'in-ring', { releasedAt: RELEASED })],
    ]) {
      const list = renderList(rows, [trialFor('AKC')]);

      // Nothing posted and waiting: no print line, and never a "printed" claim.
      expect(list.queryByText(/results to print|Print status/)).not.toBeInTheDocument();
      expect(list.queryByText(/printed/i)).not.toBeInTheDocument();
      cleanup();
    }
  });

  it('an unreadable release is not an empty print queue, alone or beside finished classes', () => {
    for (const rows of [
      [row('a', 'release-unknown', { releasedAt: undefined })],
      [row('a', 'done'), row('b', 'release-unknown', { releasedAt: undefined })],
    ]) {
      const list = renderList(rows, [trialFor('AKC')]);

      expect(list.getByText('Print status not known yet')).toBeInTheDocument();
      expect(list.queryByText(/printed/i)).not.toBeInTheDocument();
      cleanup();
    }
  });

  it('lists posted classes awaiting print as work, not a tick', () => {
    const list = renderList([row('a', 'released')], [trialFor('AKC')]);

    expect(list.getByRole('link', { name: '1 class with results to print' })).toBeInTheDocument();
    expect(list.queryByText('Print status not known yet')).not.toBeInTheDocument();
  });

  it('marks each line by state: done, to do, and unavailable (MYK9-2961)', async () => {
    const stateIn = (rows: ResultsClassRow[], text: string | RegExp) =>
      renderList(rows, [trialFor('AKC')])
        .getByText(text)
        .closest('li')
        ?.getAttribute('data-state');

    expect(stateIn([row('a', 'done')], 'Every class is posted')).toBe('done');
    cleanup();
    // The first open line is promoted above the list; the second keeps its open mark in the list.
    const list = renderList(
      [row('a', 'ready-to-release'), row('b', 'released')],
      [trialFor('AKC')]
    );
    // Post is promoted once this device says nothing of the class is waiting to be sent.
    await list.findByText('Post results');
    expect(list.getByText(/to print/).closest('li')).toHaveAttribute('data-state', 'open');
    cleanup();
    expect(
      stateIn(
        [row('a', 'release-unknown', { releasedAt: undefined })],
        'Print status not known yet'
      )
    ).toBe('unknown');
  });

  it('promotes only the first open line as the next step, and shows it once (MYK9-3249)', async () => {
    const list = renderList(
      [row('a', 'ready-to-release'), row('b', 'released')],
      [trialFor('AKC')]
    );
    await list.findByText('Post results');
    const promoted = list.getByRole('link', {
      name: '1 class: results not shown to exhibitors yet',
    });

    expect(promoted.closest('[data-next-step]')).toHaveAttribute('data-next-step', 'unreleased');
    expect(promoted).toHaveTextContent('Post results');
    expect(list.getAllByText('1 class: results not shown to exhibitors yet')).toHaveLength(1);
    // The other open lines stay in their group, each with its own action, not promoted.
    const print = list.getByRole('link', { name: '1 class with results to print' });
    expect(print.closest('[data-next-step]')).toBeNull();
    expect(
      within(list.getByRole('region', { name: 'Before you close' })).getByRole('link', {
        name: '1 class with results to print',
      })
    ).toBe(print);
    expect(
      within(list.getByRole('region', { name: 'Wrap up' })).getByRole('link', {
        name: 'Close the show',
      })
    ).toBeInTheDocument();
  });

  it('promotes Close the show once nothing else is open, without claiming the show can close', async () => {
    // Already sent, so no send is promoted ahead of what this test is about.
    sends.current = [{ organization: 'AKC', status: 'submitted' }];
    const list = renderList([row('a', 'done')], [trialFor('AKC')]);
    const close = list.getByRole('link', { name: 'Close the show' });

    expect(close.closest('[data-next-step]')).toHaveAttribute('data-next-step', 'close');
    expect(close).toHaveAccessibleDescription(/Next step/);
    expect(list.queryByRole('region', { name: 'Wrap up' })).toBeInTheDocument();
  });

  it('a ticked line is plain text, not a link; an open line keeps its link', () => {
    const list = renderList(
      [row('a', 'done'), row('b', 'cancelled'), row('c', 'released')],
      [trialFor('AKC')]
    );

    expect(list.queryByRole('link', { name: /Every class is posted/ })).not.toBeInTheDocument();
    expect(list.getByText('Every class is posted').closest('a')).toBeNull();
    expect(list.getByRole('link', { name: '1 class with results to print' })).toHaveAttribute(
      'href',
      '/shows/show-1?class=c'
    );
  });

  it.each([
    ['AKC', 'Send results to AKC', ['Send results to UKC', 'Send results to ASCA']],
    ['UKC', 'Send results to UKC', ['Send results to AKC', 'Send results to ASCA']],
    ['ASCA', 'Send results to ASCA', ['Send results to AKC', 'Send results to UKC']],
  ])('%s shows its own lines and none of the others', (registryId, own, others) => {
    const list = renderList(SHOW_ROWS, [trialFor(registryId)]);

    expect(list.getByRole('link', { name: own })).toBeInTheDocument();
    for (const other of others) expect(list.queryByRole('link', { name: other })).toBeNull();
  });

  it('words the judge line for the registry', () => {
    const list = renderList(SHOW_ROWS, [trialFor('UKC')]);

    expect(list.getByRole('link', { name: '1 class needs judge signature' })).toHaveAttribute(
      'href',
      '/shows/show-1/results#judge-days'
    );
  });

  it('keeps Close the show when the show has no classes or trials yet', () => {
    const list = renderList([], []);

    expect(list.getByRole('link', { name: 'Close the show' })).toBeInTheDocument();
  });

  it('opens the after-show packet for the trial, and names the trial when there are several', async () => {
    const onOpen = vi.fn();
    const user = userEvent.setup();
    const first = {
      ...trialFor('AKC'),
      id: 'trial-1',
      name: 'Trial 1',
    } as unknown as SyncableTrial;
    const second = {
      ...trialFor('AKC'),
      id: 'trial-2',
      name: 'Trial 2',
    } as unknown as SyncableTrial;
    render(
      <ResultsFinishRow
        showId="show-1"
        trials={[first, second]}
        rows={SHOW_ROWS}
        entries={[]}
        entriesTrusted
        flaggedPulls={flags.current}
        onOpenAfterShow={onOpen}
      />
    );

    // MYK9-3249: one control; it opens a labelled choice of trial.
    expect(screen.queryByRole('button', { name: 'After-show packet: Trial 1' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'After-show packet: choose trial' }));
    expect(
      await screen.findByRole('menuitem', { name: 'After-show packet: Trial 1' })
    ).toBeInTheDocument();
    await user.click(screen.getByRole('menuitem', { name: 'After-show packet: Trial 2' }));

    expect(onOpen).toHaveBeenCalledWith('trial-2');
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("names the single trial's button for what it opens", () => {
    render(
      <ResultsFinishRow
        showId="show-1"
        trials={[trialFor('AKC')]}
        rows={SHOW_ROWS}
        entries={[]}
        entriesTrusted
        flaggedPulls={flags.current}
        onOpenAfterShow={vi.fn()}
      />
    );

    expect(screen.getByRole('button', { name: 'Open after-show packet' })).toBeInTheDocument();
  });

  // MYK9-2184: one accessible query for presence AND absence, so an absence check cannot pass
  // with a differently worded line still on screen.
  const HANDLER_LINE = {
    name: /^\d+ dogs? ha(s|ve) the same handler as another dog in their class\./,
  };
  const handlerEntry = (id: string, handlerId?: string | null, overrides = {}) =>
    fromAny<SecretaryEntry, unknown>({
      id,
      class_id: 'open-1',
      entry_status: 'confirmed',
      ...(handlerId === undefined ? {} : { handler_id: handlerId }),
      ...overrides,
    });
  const renderHandlers = (entries: SecretaryEntry[], entriesTrusted = true) => {
    render(
      <ResultsFinishRow
        showId="show-1"
        trials={[trialFor('AKC')]}
        rows={SHOW_ROWS}
        entries={entries}
        entriesTrusted={entriesTrusted}
        flaggedPulls={flags.current}
      />
    );
    return within(screen.getByRole('region', { name: 'Finish the show' }));
  };

  it('positive control: two dogs sharing a handler show the link to those entries (MYK9-2031)', () => {
    const list = renderHandlers([handlerEntry('e1', 'p1'), handlerEntry('e2', 'p1')]);

    const link = list.getByRole('link', HANDLER_LINE);
    expect(link).toHaveAccessibleName(
      '2 dogs have the same handler as another dog in their class. Check who is handling each one.'
    );
    expect(link).toHaveAttribute('href', '/shows/show-1/entries?class=open-1&dogs=e1%2Ce2');
  });

  it('drops the line once one dog is reassigned to another handler', () => {
    const list = renderHandlers([handlerEntry('e1', 'p1'), handlerEntry('e2', 'p2')]);

    expect(list.queryByRole('link', HANDLER_LINE)).not.toBeInTheDocument();
  });

  it('says nothing about handlers while the entries read is stale, even with a clash in it', () => {
    const list = renderHandlers([handlerEntry('e1', 'p1'), handlerEntry('e2', 'p1')], false);

    expect(list.queryByRole('link', HANDLER_LINE)).not.toBeInTheDocument();
  });

  it('says nothing about handlers while a live entry lacks handler_id (incomplete projection)', () => {
    const list = renderHandlers([
      handlerEntry('e1', 'p1'),
      handlerEntry('e2', 'p1'),
      handlerEntry('e3'),
    ]);

    expect(list.queryByRole('link', HANDLER_LINE)).not.toBeInTheDocument();
  });

  it('ignores a withdrawn entry that lacks handler_id when the rest is complete and clashing', () => {
    const list = renderHandlers([
      handlerEntry('e1', 'p1'),
      handlerEntry('e2', 'p1'),
      handlerEntry('e3', undefined, { entry_status: 'withdrawn' }),
    ]);

    expect(list.getByRole('link', HANDLER_LINE)).toBeInTheDocument();
  });

  // MYK9-2145: a flag stays a flag until the secretary confirms it at the Check-in desk.
  // MYK9-2180: the line reads `useCloseoutFlaggedPulls`, the one read the close step shares.
  const flagged = (id: string, dogId: string, entryStatus = 'confirmed') =>
    fromAny<SecretaryEntry, unknown>({
      id,
      dog_id: dogId,
      class_id: 'open-1',
      entry_status: entryStatus,
      check_in_status: 'pulled',
      is_scored: false,
      payment_status: 'paid',
      payment_method: 'online',
      dog: { name: `Dog ${dogId}`, call_name: null },
      class: { name: 'Open' },
    });
  const FLAG_LABEL = '2 dogs flagged as pulled at the show, not confirmed.';

  it('lists unconfirmed pull flags with a link to the Check-in desk, the other lines unchanged', () => {
    flags.current = readFlags([flagged('e1', 'dog-1'), flagged('e2', 'dog-2')]);
    const list = renderList(SHOW_ROWS, [trialFor('AKC')]);

    expect(list.getByRole('link', { name: FLAG_LABEL })).toHaveAttribute(
      'href',
      '/shows/show-1/entries?tab=exceptions&exception=check-in'
    );
    expect(
      list.getByRole('link', { name: '2 classes: results not shown to exhibitors yet' })
    ).toBeInTheDocument();
    expect(list.getByRole('link', { name: '1 class with results to print' })).toBeInTheDocument();
    expect(list.getByRole('link', { name: 'Close the show' })).toBeInTheDocument();
    expect(list.queryByRole('group', { name: /class list/ })).not.toBeInTheDocument();
  });

  it('lists no flag line once the desk confirmed the pull', () => {
    flags.current = readFlags([flagged('e1', 'dog-1', 'scratched')]);
    renderList(SHOW_ROWS, [trialFor('AKC')]);

    expect(screen.queryByText(/flagged as pulled/)).not.toBeInTheDocument();
  });

  it('says it could not check, with no count, when the latest entries read failed', () => {
    flags.current = FAILED_FLAGS;
    // The stale rows still hold flags; none of them may be counted.
    const list = renderList(SHOW_ROWS, [trialFor('AKC')], [flagged('e1', 'dog-1')]);

    expect(
      list.getByText("Couldn't check for dogs flagged as pulled at the show.")
    ).toBeInTheDocument();
    expect(list.queryByText(/not confirmed/)).not.toBeInTheDocument();
    expect(list.queryByRole('link', { name: /flagged as pulled/ })).not.toBeInTheDocument();
  });

  // MYK9-2180: a flag with no joined class is listed here with Confirm and Clear, in one neutral
  // group, each row named by its trial day and entry.
  const GROUP = "Not on this device's class list";
  const orphan = (id: string, trialDate = '2026-11-21', trialNumber = '1') =>
    fromAny<SecretaryEntry, unknown>({
      ...flagged(id, 'dog-2'),
      class: null,
      trial: { trial_type: null, trial_date: trialDate, trial_number: trialNumber },
    });

  it('off-desk flags with no link are still the next action, not Close the show (MYK9-2961)', () => {
    // Already sent, so no send is promoted ahead of what this test is about.
    sends.current = [{ organization: 'AKC', status: 'submitted' }];
    flags.current = readFlags([orphan('entry-e22222')]);
    const list = renderList([row('a', 'done')], [trialFor('AKC')]);
    const next = list.getByText(/pull/i, { selector: '[data-next-step] span' });

    expect(next.closest('[data-next-step]')).toHaveAttribute('data-next-step', 'flagged-pulls');
    // Its inline list sits inside the promoted card, and Close stays an ordinary line.
    expect(
      within(next.closest('[data-next-step]') as HTMLElement).getByRole('group', { name: GROUP })
    ).toBeInTheDocument();
    expect(
      list.getByRole('link', { name: 'Close the show' }).closest('[data-next-step]')
    ).toBeNull();
  });

  it('lists a flag whose class is not on this device under the neutral group', () => {
    flags.current = readFlags([flagged('e1', 'dog-1'), orphan('entry-e22222')]);
    const list = renderList(SHOW_ROWS, [trialFor('AKC')]);

    expect(list.getByRole('link', { name: FLAG_LABEL })).toBeInTheDocument();
    const group = within(list.getByRole('group', { name: GROUP }));
    expect(group.getByText('Dog dog-2')).toBeInTheDocument();
    expect(group.queryByText('Dog dog-1')).not.toBeInTheDocument();
    const target = 'Dog dog-2, Sat Nov 21, Trial 1, entry E22222';
    expect(group.getByRole('button', { name: `Confirm the pull for ${target}` })).toBeEnabled();
    expect(group.getByRole('button', { name: `Clear the pull flag for ${target}` })).toBeEnabled();
    expect(document.body.textContent).not.toMatch(/removed|deleted|unavailable/i);
  });

  it('tells two flags of one dog apart by trial day and entry', () => {
    flags.current = readFlags([orphan('entry-aaaaaa'), orphan('entry-bbbbbb', '2026-11-22', '2')]);
    const list = renderList(SHOW_ROWS, [trialFor('AKC')]);

    const group = within(list.getByRole('group', { name: GROUP }));
    expect(
      group.getByRole('button', {
        name: 'Confirm the pull for Dog dog-2, Sat Nov 21, Trial 1, entry AAAAAA',
      })
    ).toBeInTheDocument();
    expect(
      group.getByRole('button', {
        name: 'Confirm the pull for Dog dog-2, Sun Nov 22, Trial 2, entry BBBBBB',
      })
    ).toBeInTheDocument();
  });

  it('points to the list, not the Check-in desk, when the desk can resolve none of the flags', () => {
    flags.current = readFlags([orphan('e2')]);
    const list = renderList(SHOW_ROWS, [trialFor('AKC')]);

    expect(list.queryByRole('link', { name: /flagged as pulled/ })).not.toBeInTheDocument();
    expect(
      list.getByText(
        "1 dog flagged as pulled at the show, not confirmed. Confirm or clear each one under Not on this device's class list on this page."
      )
    ).toBeInTheDocument();
    expect(list.getByRole('group', { name: GROUP })).toBeInTheDocument();
  });

  it('lists a refund to decide with when the club is paid, linking to Pulls (MYK9-2427)', () => {
    const entry = fromAny<SecretaryEntry, unknown>({
      id: 'e1',
      entry_status: 'withdrawn',
      payment_status: 'paid',
      payment_method: 'online',
    });
    render(
      <ResultsFinishRow
        showId="show-1"
        trials={[trialFor('AKC')]}
        rows={SHOW_ROWS}
        entries={[entry]}
        entriesTrusted
        flaggedPulls={flags.current}
      />
    );
    const list = within(screen.getByRole('region', { name: 'Finish the show' }));
    const link = list.getByRole('link', { name: /1 refund to decide/ });
    expect(link).toHaveAttribute('href', getEntryListHref('show-1', 'pulls'));
    expect(link).toHaveTextContent('promised within five business days');
  });

  it('says the refund count is unknown when the entries read failed, even with nothing in the snapshot', () => {
    const list = renderList(SHOW_ROWS, [trialFor('AKC')], [], false);
    expect(list.getByText(/Refunds to decide: the entries could not be refreshed/)).toBeVisible();
  });
});

describe('ResultsFinishRow: where the show stands (MYK9-3591)', () => {
  const dated = (day: string) =>
    ({ ...trialFor('AKC'), trialDate: day }) as unknown as SyncableTrial;
  const renderShow = (
    rows: ResultsClassRow[],
    props: Partial<ComponentProps<typeof ResultsFinishRow>> = {}
  ) => {
    render(
      <ResultsFinishRow
        showId="show-1"
        trials={[trialFor('AKC')]}
        rows={rows}
        entries={[]}
        entriesTrusted
        flaggedPulls={NO_FLAGS}
        onOpenAfterShow={vi.fn()}
        {...props}
      />
    );
    return within(screen.getByRole('region', { name: 'Finish the show' }));
  };
  const half = () => row('half', 'in-ring', { scoredCount: 2 });

  it('a closed show promotes nothing and no longer offers to close', () => {
    const list = renderShow([half()], { closed: true, closedAt: '2026-11-15T23:00:00Z' });

    expect(list.getByText('Show closed')).toBeInTheDocument();
    expect(
      list.getByText('Closed on this device. 2 changes will send when you are back online.')
    ).toBeInTheDocument();
    expect(list.queryByRole('link', { name: 'Close the show' })).toBeNull();
    expect(
      list.getByRole('link', { name: '1 class has dogs without a result' })
    ).toBeInTheDocument();
    expect(list.getByRole('link', { name: 'Reopen show' })).toHaveAttribute(
      'href',
      '/shows/show-1/results?step=close'
    );
    expect(list.getByRole('link', { name: 'Submission records' })).toHaveAttribute(
      'href',
      '/shows/show-1/results?step=submit'
    );
  });

  it.each([
    [
      { queueSize: 3, queueKnown: true, refusedCount: 1, isOnline: false },
      '1 change on this device could not be sent and needs your attention. ' +
        'Closed on this device. 2 changes will send when you are back online.',
    ],
    [
      { queueSize: 0, queueKnown: false, refusedCount: 0, isOnline: true },
      'Unsent changes on this device not checked.',
    ],
  ])('a closed show never promises to send refused or unread work (%o)', (state, note) => {
    const usual = sync.current;
    sync.current = state;
    try {
      const list = renderShow([half()], { closed: true, closedAt: '2026-11-15T23:00:00Z' });
      expect(list.getByText(note)).toBeInTheDocument();
    } finally {
      sync.current = usual;
    }
  });

  it('does not offer to close a show that is not published', () => {
    const list = renderShow([row('done', 'done', { scoredCount: 4 })], { unpublished: true });

    expect(list.getByText('A show can be closed once it is published.')).toBeInTheDocument();
    // The Close row stays as a way to the step, never promoted as the next thing to do.
    expect(list.getByRole('link', { name: 'Close the show' })).not.toHaveAccessibleDescription(
      /Next step/
    );
    expect(list.queryByText(/Every check myK9 can make is done/)).toBeNull();
  });

  it('says there is nothing to finish before the first score', () => {
    useTrialStore.setState({
      trialsHasConfirmedSnapshot: true,
      trialClassesHasConfirmedSnapshot: true,
    });
    const list = renderShow([row('a', 'not-started', { scoredCount: 0 })], {
      trials: [dated('2099-02-08')],
    });

    expect(list.getByText('Nothing to finish yet')).toBeInTheDocument();
    expect(list.getByText(/^The show starts/)).toBeInTheDocument();
    expect(list.queryByRole('link', { name: /without a result|still to be scored/ })).toBeNull();
    expect(list.getByText('Available any time')).toBeInTheDocument();
  });

  it('lists dogs still to be scored, without promoting them before the last show day', () => {
    const list = renderShow([half()], { trials: [dated('2099-02-08')] });
    const line = list.getByRole('link', { name: '1 class still to be scored' });

    expect(line.closest('[data-next-step]')).toBeNull();
  });

  it('never claims the show is ready: it offers Close and says nothing else (MYK9-3591)', () => {
    render(
      <FinishNextStep
        item={{
          key: 'close',
          state: 'open',
          label: 'Close the show',
          href: '/shows/show-1/results?step=close',
          opensClassList: false,
        }}
      />
    );

    expect(screen.queryByText(/ready|every check/i)).toBeNull();
    expect(screen.getByRole('link', { name: 'Close the show' })).toHaveAccessibleDescription(
      'Next step'
    );
  });
});
