import type React from 'react';
import { createDatabaseError } from '@/services/database/databaseError';
import { screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { fromAny } from '@total-typescript/shoehorn';

import { render } from '@/test/utils/testUtils';
import type { SyncableTrial } from '@/store/trial-store-types';
import type { Show } from '@/types/show-types';

import { useShowAttentionLabelStore } from '../showAttentionLabelStore';
import ShowDeskPanel from '../ShowDeskPanel';

// The Requirements row reads the class replica; these tests do not exercise it.
// The card hook also reads the printed-sheet rows (MYK9-2103); not under test here.
vi.mock('@/hooks/queries/usePrintedSheetEntries', () => ({
  usePrintedSheetEntries: () => ({ data: undefined }),
}));
vi.mock('@/features/at-show/useLiveClasses', () => ({ useLiveClasses: () => null }));
vi.mock('@/services/database/supabaseClient', () => ({
  supabase: { from: vi.fn() },
  createDatabaseError,
}));
vi.mock('@/services/database/day-of-operations', () => ({}));
vi.mock('@/services/database/entries/lifecycle', () => ({}));
vi.mock('@/features/show-live-sync/showChangeSignal', () => ({
  subscribeToShowChanges: vi.fn(() => () => undefined),
}));
vi.mock('@/services/replication', () => ({
  replicatedClassesTable: { updateClass: vi.fn(), subscribe: vi.fn(() => () => undefined) },
  replicatedPaperworkPrintsTable: {
    subscribe: vi.fn(() => () => undefined),
    sync: vi.fn(async () => ({ success: true })),
    getByShow: vi.fn(async () => []),
    voidPrint: vi.fn(async () => undefined),
  },
}));
vi.mock('@/store/messageStore', () => ({
  useMessageStore: (
    selector: (state: {
      getOrCreateThread: ReturnType<typeof vi.fn>;
      sendMessage: ReturnType<typeof vi.fn>;
    }) => unknown
  ) => selector({ getOrCreateThread: vi.fn(), sendMessage: vi.fn() }),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const publishState = vi.hoisted(() => ({ count: 0, unread: false }));
vi.mock('@/features/publishing/usePublishAttention', () => ({
  usePublishAttention: () => ({
    show: null,
    isDraft: false,
    required: { state: 'ready', blockers: [] },
    registryItems: [],
    registry: null,
    count: publishState.count,
    unread: publishState.unread,
  }),
}));
// The finished class's shared results read (MYK9-2693) is covered by its own tests.
vi.mock('../cockpit/FocusedClassResultsData', () => ({
  FocusedClassResultsDataProvider: ({ children }: { children: React.ReactNode }) => children,
}));
// A finished class's scores and post bar (MYK9-2693) are covered in FocusedClassResults.test.tsx.
vi.mock('../cockpit/FocusedClassResults', () => ({
  FocusedClassResults: () => <div data-testid="focused-class-results" />,
}));
// jsdom has no layout: the cockpit splits on its own measured width (cockpitSplit.ts), so a test
// sets the width it would measure. Null (unmeasured) is the stacked layout.
const cockpitWidth = vi.hoisted(() => ({ value: null as number | null }));
vi.mock('@/hooks/useElementWidth', () => ({
  useElementWidth: () => ({ ref: { current: null }, width: cockpitWidth.value }),
}));

const show = {
  id: 'show-1',
  name: 'Spring Trial',
  clubName: 'Calm Canine Club',
  organization: 'AKC',
  startDate: '2026-06-12',
  endDate: '2026-06-14',
} as Show;

const trial = fromAny<SyncableTrial, unknown>({
  id: 'trial-1',
  showId: 'show-1',
  showName: 'Spring Trial',
  name: 'Friday AM',
  trialDate: '2026-06-12',
  trialNumber: 'Friday AM',
  timezone: 'America/New_York',
  order: '1',
  status: 'In Progress',
  _version: 1,
  _lastModified: new Date(),
  _lastModifiedBy: 'test',
  _syncStatus: 'synced',
});

const now = new Date('2026-06-12T15:00:00.000Z');

describe('ShowDeskPanel cockpit', () => {
  // cmdk (the Filter menu) scrolls rows into view; jsdom has no scrollIntoView.
  const originalScrollIntoView = Element.prototype.scrollIntoView;
  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn();
  });
  afterEach(() => {
    Element.prototype.scrollIntoView = originalScrollIntoView;
  });

  it('places filters over a Trial-grouped schedule and focuses a selected Class', async () => {
    const { user } = render(
      <ShowDeskPanel
        show={show}
        trials={[trial]}
        classes={[
          {
            id: 'class-1',
            trialId: 'trial-1',
            name: 'Container Novice',
            status: 'Scheduled',
            time: '9:00 AM',
          },
          {
            id: 'class-2',
            trialId: 'trial-1',
            name: 'Interior Advanced',
            status: 'In Progress',
            time: '10:00 AM',
          },
        ]}
        entries={[]}
        canManageShow
        scopeNow={now}
      />,
      { initialRoute: '/shows/show-1/show-day' }
    );

    expect(screen.getByRole('button', { name: 'Filter' })).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: /Schedule filters/ })).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /^(Collapse|Expand) Friday AM · June 12/i })
    ).toBeInTheDocument();
    // The class header names its trial, not only the schedule (Codex review of #5158).
    expect(
      screen.getAllByTestId('focused-class-header').some(h => /Friday AM/.test(h.textContent ?? ''))
    ).toBe(true);
    expect(screen.getAllByRole('heading', { name: 'Interior Advanced' })).not.toHaveLength(0);

    await user.click(screen.getByText('Container Novice'));
    expect(screen.getAllByRole('heading', { name: 'Container Novice' })).not.toHaveLength(0);
  });

  it('writes focus and anchor into the scoring return link (All days leaves day unset)', async () => {
    const { user } = render(
      <ShowDeskPanel
        show={show}
        trials={[trial]}
        classes={[
          { id: 'class-1', trialId: 'trial-1', name: 'Container Novice', status: 'Scheduled' },
          { id: 'class-2', trialId: 'trial-1', name: 'Interior Advanced', status: 'In Progress' },
        ]}
        entries={[]}
        canManageShow
        scopeNow={now}
      />,
      { initialRoute: '/shows/show-1/show-day' }
    );

    await user.click((await screen.findAllByRole('button', { name: /^Actions for/ }))[0]!);
    const scoreLink = await screen.findAllByRole('menuitem', { name: /score this class/i });
    expect(decodeURIComponent(scoreLink[0]?.getAttribute('href') ?? '')).toContain(
      'returnTo=/shows/show-1?focus=class-2'
    );
  });

  it('keeps Trial summaries and deliberate focus while collapsing and filtering the schedule', async () => {
    const { user } = render(
      <ShowDeskPanel
        show={show}
        trials={[trial]}
        classes={[
          {
            id: 'class-1',
            trialId: 'trial-1',
            name: 'Container Novice',
            status: 'Scheduled',
            time: '9:00 AM',
          },
          {
            id: 'class-2',
            trialId: 'trial-1',
            name: 'Interior Advanced',
            status: 'In Progress',
            time: '10:00 AM',
          },
        ]}
        entries={[]}
        canManageShow
        scopeNow={now}
      />,
      { initialRoute: '/shows/show-1/show-day?focus=class-1' }
    );

    const trialTrigger = screen.getByRole('button', {
      name: /^(Collapse|Expand) Friday AM · June 12/i,
    });
    expect(trialTrigger).toHaveTextContent('2 classes · 1 running');
    await user.click(trialTrigger);
    expect(screen.queryByRole('button', { name: 'Container Novice' })).not.toBeInTheDocument();

    await user.click(trialTrigger);
    await user.click(screen.getByRole('button', { name: 'Filter' }));
    await user.click(await screen.findByRole('option', { name: /^In progress/ }));
    expect(screen.queryByRole('button', { name: 'Container Novice' })).not.toBeInTheDocument();
    // MYK9-1727: a filter change that hides the picked class lets it go, so it is not left open
    // beside a list that hides it; the in-progress class becomes the default.
    expect(screen.queryByRole('heading', { name: 'Container Novice' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('heading', { name: 'Interior Advanced' })).not.toHaveLength(0);

    await user.click(screen.getByRole('button', { name: 'Remove filter Status: In progress' }));
    expect(screen.getByRole('button', { name: 'Container Novice' })).toBeInTheDocument();
  });

  it('mounts the focused Class panel once, inline, on a narrow viewport', async () => {
    const { user } = render(
      <ShowDeskPanel
        show={show}
        trials={[trial]}
        classes={[
          { id: 'class-1', trialId: 'trial-1', name: 'Container Novice', status: 'Scheduled' },
          { id: 'class-2', trialId: 'trial-1', name: 'Interior Advanced', status: 'In Progress' },
        ]}
        entries={[]}
        canManageShow
        scopeNow={now}
      />,
      { initialRoute: '/shows/show-1/show-day?focus=class-1' }
    );

    expect(
      within(screen.getByTestId('cockpit-inline-focus')).getByRole('heading', {
        name: 'Container Novice',
      })
    ).toBeInTheDocument();
    expect(screen.queryByTestId('cockpit-split-focus')).not.toBeInTheDocument();
    expect(screen.getAllByRole('heading', { name: 'Container Novice' })).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'Interior Advanced' }));
    expect(
      within(screen.getByTestId('cockpit-inline-focus')).getByRole('heading', {
        name: 'Interior Advanced',
      })
    ).toBeInTheDocument();
    expect(screen.getAllByTestId('cockpit-inline-focus')).toHaveLength(1);
  });

  it('mounts the focused Class panel once, in the split column, on a wide cockpit', () => {
    cockpitWidth.value = 1000;

    try {
      render(
        <ShowDeskPanel
          show={show}
          trials={[trial]}
          classes={[
            { id: 'class-1', trialId: 'trial-1', name: 'Container Novice', status: 'Scheduled' },
            { id: 'class-2', trialId: 'trial-1', name: 'Interior Advanced', status: 'In Progress' },
          ]}
          entries={[]}
          canManageShow
          scopeNow={now}
        />,
        { initialRoute: '/shows/show-1/show-day?focus=class-1' }
      );

      expect(
        within(screen.getByTestId('cockpit-split-focus')).getByRole('heading', {
          name: 'Container Novice',
        })
      ).toBeInTheDocument();
      expect(screen.queryByTestId('cockpit-inline-focus')).not.toBeInTheDocument();
      expect(screen.getAllByRole('heading', { name: 'Container Novice' })).toHaveLength(1);
    } finally {
      cockpitWidth.value = null;
    }
  });

  // MYK9-1727: the Filter row sits under the schedule heading, and while a filter is on the
  // heading's how-to line becomes "Showing N of M classes." with a way back to all of them.
  it('puts the Filter under the schedule heading and says how many classes are showing', async () => {
    const { user } = render(
      <ShowDeskPanel
        show={show}
        trials={[trial]}
        classes={[
          { id: 'class-1', trialId: 'trial-1', name: 'Container Novice', status: 'Scheduled' },
          { id: 'class-2', trialId: 'trial-1', name: 'Interior Advanced', status: 'In Progress' },
        ]}
        entries={[]}
        canManageShow
        scopeNow={now}
      />,
      { initialRoute: '/shows/show-1/show-day?filter=in-progress' }
    );

    const heading = screen.getByRole('region', { name: /^(Show|Today's) schedule$/ });
    expect(within(heading).getByRole('button', { name: /^Filter/ })).toBeInTheDocument();
    expect(within(heading).getByText('Showing 1 of 2 classes.')).toBeInTheDocument();

    await user.click(within(heading).getByRole('button', { name: 'Show all classes' }));
    expect(screen.queryByText(/^Showing /)).not.toBeInTheDocument();
  });

  // MYK9-1727: a class that is only in the URL (not clicked this visit) and that the filter hides
  // leaves a prompt, not its panel. A clicked class staying open is cockpitFocusRules.test.ts.
  // MYK9-1727 review: the secretary's own work (here, completing the class) moves her clicked
  // class out of "In progress"; it stays open, saying why it left the list.
  it('keeps a clicked class open when its own change takes it out of the filter', async () => {
    const classesWith = (status: string) => [
      { id: 'class-1', trialId: 'trial-1', name: 'Container Novice', status: 'In Progress' },
      { id: 'class-2', trialId: 'trial-1', name: 'Interior Advanced', status },
    ];
    const panel = (status: string) => (
      <ShowDeskPanel
        show={show}
        trials={[trial]}
        classes={classesWith(status)}
        entries={[]}
        canManageShow
        scopeNow={now}
      />
    );
    const { user, rerender } = render(panel('In Progress'), {
      initialRoute: '/shows/show-1/show-day?filter=in-progress',
    });
    await user.click(screen.getByRole('button', { name: 'Interior Advanced' }));

    rerender(panel('Completed'));
    expect(screen.queryByRole('button', { name: 'Interior Advanced' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('heading', { name: 'Interior Advanced' })).not.toHaveLength(0);
    expect(screen.getByText(/no longer matches your filter/)).toBeInTheDocument();
  });

  it('shows a pick-a-class prompt when the filter hides a class the URL names', () => {
    cockpitWidth.value = 1000;
    onTestFinished(() => {
      cockpitWidth.value = null;
    });
    render(
      <ShowDeskPanel
        show={show}
        trials={[trial]}
        classes={[
          { id: 'class-1', trialId: 'trial-1', name: 'Container Novice', status: 'Scheduled' },
          { id: 'class-2', trialId: 'trial-1', name: 'Interior Advanced', status: 'In Progress' },
        ]}
        entries={[]}
        canManageShow
        scopeNow={now}
      />,
      { initialRoute: '/shows/show-1/show-day?focus=class-1&filter=in-progress' }
    );

    expect(screen.queryByTestId('cockpit-split-focus')).not.toBeInTheDocument();
    expect(screen.getByTestId('cockpit-split-empty')).toHaveTextContent(
      'Pick a class from the schedule to see its checklist.'
    );
  });

  it('shows no pick-a-class prompt beside a schedule the filter has emptied', () => {
    cockpitWidth.value = 1000;
    onTestFinished(() => {
      cockpitWidth.value = null;
    });
    render(
      <ShowDeskPanel
        show={show}
        trials={[trial]}
        classes={[
          { id: 'class-1', trialId: 'trial-1', name: 'Container Novice', status: 'Scheduled' },
        ]}
        entries={[]}
        canManageShow
        scopeNow={now}
      />,
      { initialRoute: '/shows/show-1/show-day?filter=in-progress' }
    );

    expect(screen.getByText('No classes match this filter.')).toBeInTheDocument();
    expect(screen.queryByTestId('cockpit-split-empty')).not.toBeInTheDocument();
    expect(screen.queryByTestId('cockpit-split-focus')).not.toBeInTheDocument();
  });

  it('restores the URL-backed schedule anchor without changing Class focus', async () => {
    cockpitWidth.value = 700;
    onTestFinished(() => {
      cockpitWidth.value = null;
    });
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;

    render(
      <ShowDeskPanel
        show={show}
        trials={[trial]}
        classes={[
          { id: 'class-1', trialId: 'trial-1', name: 'Container Novice', status: 'Scheduled' },
          { id: 'class-2', trialId: 'trial-1', name: 'Interior Advanced', status: 'In Progress' },
        ]}
        entries={[]}
        canManageShow
        scopeNow={now}
      />,
      { initialRoute: '/shows/show-1/show-day?focus=class-2&anchor=class-1' }
    );

    await waitFor(() => expect(scrollIntoView).toHaveBeenCalledOnce());
    expect(screen.getAllByRole('heading', { name: 'Interior Advanced' })).not.toHaveLength(0);
  });

  it('starts with the schedule: no setup note or summary line above or below it (MYK9-3285)', () => {
    render(
      <ShowDeskPanel
        show={show}
        trials={[{ ...trial, status: 'Scheduled' } as SyncableTrial]}
        classes={[
          { id: 'class-1', trialId: 'trial-1', name: 'Container Novice', status: 'Scheduled' },
        ]}
        entries={[]}
        canManageShow
        scopeNow={new Date('2026-06-01T15:00:00.000Z')}
        attentionExtras={{ incidentReportableCount: 0, tasksOpenCount: 0 }}
      />,
      { initialRoute: '/shows/show-1/show-day' }
    );

    expect(screen.queryByText(/Select a Class to focus it/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Show-day work has not started/)).not.toBeInTheDocument();
    expect(screen.queryByText(/attention across the show/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Before you publish/)).not.toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/their normal pages/);
  });

  // MYK9-3254: the shell puts the tab strip above this panel, so the first thing a secretary reads
  // under the tabs is the schedule, even when publish steps are waiting.
  it('puts the schedule region before every other section under the tabs (MYK9-3254)', () => {
    publishState.count = 2;
    render(
      <ShowDeskPanel
        show={show}
        trials={[{ ...trial, status: 'Scheduled' } as SyncableTrial]}
        classes={[
          { id: 'class-1', trialId: 'trial-1', name: 'Container Novice', status: 'Scheduled' },
        ]}
        entries={[]}
        canManageShow
        scopeNow={new Date('2026-06-10T15:00:00.000Z')}
        attentionExtras={{ incidentReportableCount: 0, tasksOpenCount: 0 }}
      />,
      { initialRoute: '/shows/show-1/show-day' }
    );
    publishState.count = 0;

    const panel = screen.getByRole('region', { name: /^(Show|Today's) schedule$/ });
    const before = (candidate: Element) =>
      Boolean(candidate.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING);
    const sectionsAbove = Array.from(document.querySelectorAll('section, [role="region"]')).filter(
      candidate => candidate !== panel && !candidate.contains(panel) && before(candidate)
    );
    expect(
      sectionsAbove.map(
        candidate => candidate.getAttribute('aria-label') ?? candidate.textContent?.slice(0, 40)
      )
    ).toEqual([]);
    // The checklist exists in this state, so the assertion above is about order, not absence.
    expect(screen.getByRole('region', { name: 'Ready for show day' })).toBeInTheDocument();
  });

  it('keeps the class Actions menu available even when it is not an attention item', async () => {
    const { user } = render(
      <ShowDeskPanel
        show={show}
        trials={[trial]}
        classes={[
          { id: 'class-1', trialId: 'trial-1', name: 'Container Novice', status: 'Scheduled' },
        ]}
        entries={[]}
        canManageShow
        scopeNow={now}
      />,
      { initialRoute: '/shows/show-1/show-day?focus=class-1' }
    );

    await user.click((await screen.findAllByRole('button', { name: /^Actions for/ }))[0]!);
    // MYK9-2119: a class is run on Show Desk, so its menu has no door to the class page.
    expect(await screen.findByRole('menuitem', { name: /score this class/i })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /view entries and results/i })).toBeNull();
    // MYK9-1796: scoresheet entry, class reports and class entries are the step bar's and the
    // entries table's now, not Class work links.
    expect(screen.queryByRole('link', { name: /enter results from scoresheet/i })).toBeNull();
    expect(screen.queryByRole('link', { name: /class reports/i })).toBeNull();
    expect(screen.queryByRole('link', { name: /entries for this class/i })).toBeNull();
    // MYK9-1324: the panel's "Class setup" link went with the Select classes table.
    expect(screen.queryByRole('link', { name: /class setup/i })).toBeNull();
    expect(screen.queryByRole('link', { name: /run order and class setup/i })).toBeNull();
  });

  it('renders no Your show button row: setup verbs live in Actions (MYK9-1317)', () => {
    render(
      <ShowDeskPanel
        show={show}
        trials={[trial]}
        classes={[
          { id: 'class-1', trialId: 'trial-1', name: 'Container Novice', status: 'Scheduled' },
          { id: 'class-2', trialId: 'trial-1', name: 'Container Advanced', status: 'Scheduled' },
        ]}
        entries={[]}
        canManageShow
        scopeNow={now}
      />,
      { initialRoute: '/shows/show-1' }
    );

    expect(screen.getByRole('heading', { level: 2, name: 'Your show' })).toBeInTheDocument();
    for (const name of [/^add trial$/i, /^select classes$/i]) {
      expect(screen.queryByRole('link', { name })).toBeNull();
      expect(screen.queryByRole('button', { name })).toBeNull();
    }
    // Paper scoring is per class: its one door is the focused class's step bar, never a
    // show-level button that would have needed a class picker.
    expect(screen.queryByRole('link', { name: /^enter results from scoresheet$/i })).toBeNull();
  });

  it('leaves the count to the tab and keeps only an incident line loud (MYK9-3285)', () => {
    const props = {
      show,
      trials: [trial],
      classes: [
        {
          id: 'class-1',
          trialId: 'trial-1',
          name: 'Container Novice',
          status: 'Scheduled',
        } as const,
      ],
      entries: [
        { id: 'entry-1', class_id: 'class-1', entry_status: 'submitted', check_in_status: null },
      ],
      canManageShow: true,
      scopeNow: now,
    };
    const { rerender } = render(
      <ShowDeskPanel
        {...props}
        attentionExtras={{ incidentReportableCount: 0, tasksOpenCount: 0 }}
      />,
      { initialRoute: '/shows/show-1/show-day?focus=class-1&filter=all' }
    );
    expect(screen.queryByText(/attention across the show/i)).toBeNull();
    expect(screen.queryByRole('link', { name: 'Open Needs Attention' })).toBeNull();
    // The detail moved: no per-item pills on Show Desk any more.
    expect(screen.queryByRole('button', { name: /^Needs attention ·/i })).toBeNull();

    rerender(
      <ShowDeskPanel
        {...props}
        attentionExtras={{ incidentReportableCount: 1, tasksOpenCount: 0 }}
      />
    );
    expect(screen.getByText('1 incident report needs follow-up.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open Incident log' })).toBeInTheDocument();
  });

  it('counts close-out work and the publish rows in the tab count (MYK9-1727, MYK9-3285)', () => {
    publishState.count = 0;
    const props = {
      show,
      trials: [trial],
      classes: [
        {
          id: 'class-1',
          trialId: 'trial-1',
          name: 'Container Novice',
          status: 'Complete',
          judgeSignedOffAt: '2026-06-12T14:30:00.000Z',
        },
      ],
      entries: [{ id: 'entry-1', class_id: 'class-1', is_scored: true }],
      canManageShow: true,
      scopeNow: now,
      attentionExtras: { incidentReportableCount: 0, tasksOpenCount: 0 },
    };
    const { rerender } = render(<ShowDeskPanel {...props} />, {
      initialRoute: '/shows/show-1/show-day',
    });
    // A floor ("1+") when a waiting source is unread in this harness; the number is what counts.
    const before = /^(\d+)(\+?)$/.exec(useShowAttentionLabelStore.getState().label ?? '');
    const closeOut = Number(before?.[1]);
    expect(closeOut).toBeGreaterThan(0);

    publishState.count = 2;
    rerender(<ShowDeskPanel {...props} />);
    expect(useShowAttentionLabelStore.getState().label).toBe(`${closeOut + 2}${before?.[2]}`);
    publishState.count = 0;
  });

  it('hides staff entry attention when the viewer cannot manage the Show', () => {
    render(
      <ShowDeskPanel
        show={show}
        trials={[trial]}
        classes={[
          { id: 'class-1', trialId: 'trial-1', name: 'Container Novice', status: 'Scheduled' },
        ]}
        entries={[{ id: 'entry-1', class_id: 'class-1', entry_status: 'submitted' }]}
        canManageShow={false}
        scopeNow={now}
      />
    );

    expect(screen.queryByText('Review 1 entry')).not.toBeInTheDocument();
  });
});
