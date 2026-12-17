import { useState } from 'react';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { fromPartial } from '@total-typescript/shoehorn';

import { fireEvent, render, screen, waitFor, within } from '@/test/utils/testUtils';

import { ClassChecklistSection } from './ClassChecklistSection';
import type { SecretaryCockpitClass, SecretaryCockpitPaperwork } from './secretaryCockpitTypes';

vi.mock('@/services/replication', () => ({
  replicatedClassesTable: { updateClass: vi.fn(async () => 'mutation-1') },
  replicatedPaperworkPrintsTable: { confirmPrinted: vi.fn(), voidPrint: vi.fn() },
}));

// The card hook also reads the printed-sheet rows (MYK9-2103); not under test here.
vi.mock('@/hooks/queries/usePrintedSheetEntries', () => ({
  usePrintedSheetEntries: () => ({ data: undefined }),
}));
vi.mock('./useShowPaperworkPrints', () => ({
  useShowPaperworkPrints: () => ({ data: [] }),
}));
// A finished class's scores and post bar (MYK9-2693) are covered in FocusedClassResults.test.tsx.
vi.mock('./FocusedClassResults', () => ({
  FocusedClassResults: () => <div data-testid="focused-class-results" />,
}));

const sourceClass = fromPartial<SecretaryCockpitClass>({
  id: 'c1',
  trialId: 't1',
  name: 'Novice Container',
  lifecycle: 'in-progress',
  entryCount: 4,
  scoredCount: 1,
  registryId: 'AKC',
});
const sheet = (reportId: string, label: string, printHref?: string): SecretaryCockpitPaperwork => ({
  reportId,
  label,
  state: 'unconfirmed',
  ...(printHref ? { printHref } : {}),
});
const printable = [
  sheet('check-in-sheet', 'Check-in sheet', '/print/check-in-sheet'),
  sheet('scoresheet', 'Score sheets', '/print/scoresheet'),
  sheet('results-sheet', 'Results', '/print/results-sheet'),
  sheet('result-labels', 'Result labels', '/print/result-labels'),
];

function sectionFor(
  source: SecretaryCockpitClass,
  options: { paperwork?: SecretaryCockpitPaperwork[]; canManageShow?: boolean } = {}
) {
  return (
    <ClassChecklistSection
      showId="show-1"
      sourceClass={source}
      paperwork={options.paperwork ?? printable}
      timeZone="America/New_York"
      onCommand={vi.fn()}
      printTrackingInUse={false}
      canManageShow={options.canManageShow ?? true}
      trialDate="2026-07-20"
    />
  );
}

/** Renders the section with its steps shown (the owner's "Show steps" toggle pressed). */
function renderBar(
  options: {
    paperwork?: SecretaryCockpitPaperwork[];
    canManageShow?: boolean;
    source?: SecretaryCockpitClass;
    collapsed?: boolean;
  } = {}
) {
  const view = render(sectionFor(options.source ?? sourceClass, options));
  if (!options.collapsed) fireEvent.click(screen.getByRole('button', { name: /Show steps/ }));
  return view;
}

describe('class step bar (MYK9-1783)', () => {
  it('is expanded with the count even when the show has not used the checklist', () => {
    renderBar();
    const region = screen.getByRole('region', { name: 'Class checklist' });
    expect(within(region).getAllByRole('listitem')).toHaveLength(6);
    expect(within(region).getByText('1 of 7 done')).toBeVisible();
    expect(document.querySelector('details[data-testid="class-checklist-disclosure"]')).toBeNull();
  });

  it('adds the unknown count when states are unknown', () => {
    renderBar({
      paperwork: [],
      source: fromPartial<SecretaryCockpitClass>({ id: 'c1', trialId: 't1' }),
    });
    expect(screen.getByText(/0 of 7 done · 7 unknown/)).toBeVisible();
  });

  it.each([
    ['Preliminary results', 'Print Preliminary results'],
    ['Result labels', 'Print Result labels'],
  ])('%s opens the print preview for that one report', async (label, title) => {
    const { user } = renderBar();
    await user.click(
      screen.getByRole('button', { name: new RegExp(`^${label}, .*Open print preview`) })
    );
    expect(await screen.findByText(title)).toBeInTheDocument();
    expect(screen.queryByText('Print selected sheets')).toBeNull();
  });

  it('Class started opens the start editor for a manager', async () => {
    const { user } = renderBar();
    expect(screen.queryByLabelText('Start time for Novice Container')).toBeNull();
    await user.click(screen.getByRole('button', { name: /^Class started, done\. Set start time/ }));
    expect(screen.getByLabelText('Start time for Novice Container')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByLabelText('Start time for Novice Container')).toBeNull();
  });

  it('moves focus into the time field on open and back to the step on close', async () => {
    const { user } = renderBar();
    const step = screen.getByRole('button', { name: /^Class started, done\. Set start time/ });
    await user.click(step);
    expect(screen.getByLabelText('Start time for Novice Container')).toHaveFocus();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(step).toHaveFocus();
  });

  it('returns focus to the step after a save', async () => {
    const { user } = renderBar();
    const step = screen.getByRole('button', { name: /^Class started, done\. Set start time/ });
    await user.click(step);
    await user.type(screen.getByLabelText('Start time for Novice Container'), '9:42 AM');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(screen.queryByLabelText('Start time for Novice Container')).toBeNull()
    );
    expect(step).toHaveFocus();
  });

  it('reaches Clear start from the open form whether or not the step is done', async () => {
    const { user } = renderBar({
      source: { ...sourceClass, actualStart: '2026-07-20T14:00:00.000Z' },
    });
    await user.click(screen.getByRole('button', { name: /^Class started, done\. Set start time/ }));
    expect(
      screen.getByRole('button', { name: 'Clear start time for Novice Container' })
    ).toBeInTheDocument();
  });

  it('does not reopen the editor when returning to a class', async () => {
    const { user, rerender } = renderBar();
    await user.click(screen.getByRole('button', { name: /^Class started, done\. Set start time/ }));
    rerender(sectionFor({ ...sourceClass, id: 'c2', name: 'Other Class' }));
    expect(screen.queryByLabelText(/^Start time for/)).toBeNull();
    rerender(sectionFor(sourceClass));
    expect(screen.queryByLabelText('Start time for Novice Container')).toBeNull();
  });

  it('marks only the next step with a visible Next cue, outside the accessible name', () => {
    renderBar();
    const region = screen.getByRole('region', { name: 'Class checklist' });
    expect(within(region).getAllByText('Next')).toHaveLength(1);
    const next = region.querySelector('[aria-current="step"]')!;
    expect(within(next as HTMLElement).getByText('Next')).toBeVisible();
    expect(next.getAttribute('aria-label')).not.toMatch(/Next/);
  });

  it('shows Class started as plain status to someone who cannot manage the show', () => {
    renderBar({ canManageShow: false });
    expect(screen.queryByRole('button', { name: /^Class started/ })).toBeNull();
    expect(screen.getByRole('group', { name: 'Class started, done' })).toBeInTheDocument();
  });

  it('Scoring complete links to paper scoring and returns to this class', () => {
    renderBar();
    const link = screen.getByRole('link', { name: /^Scoring complete, not done, 1 of 4 scored/ });
    const url = new URL(link.getAttribute('href')!, 'https://x.test');
    expect(url.pathname).toBe('/scoring/classes/c1/entries');
    const back = new URL(url.searchParams.get('returnTo')!, 'https://x.test');
    expect(back.searchParams.toString()).toContain('c1');
  });

  it('keeps the Judge signature step as status, with no link to Results (MYK9-2693)', () => {
    renderBar();
    // Initials are recorded once per judge per day on Results, not from a class (decision 2).
    expect(screen.queryByRole('link', { name: /Open on Results$/ })).toBeNull();
    const items = screen.getAllByRole('listitem');
    expect(within(items[items.length - 1]!).queryByRole('link')).toBeNull();
    expect(within(items[items.length - 1]!).queryByRole('button')).toBeNull();
  });

  it('names each openable step by label, state and action, and keeps a not-openable step as status', () => {
    renderBar({
      paperwork: [{ ...printable[2]!, state: 'stale' }],
    });
    expect(
      screen.getByRole('button', { name: 'Preliminary results, needs reprint. Open print preview' })
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Result labels/ })).toBeNull();
    expect(
      screen.getByRole('group', { name: 'Result labels, not done, Nothing to print yet' })
    ).toBeInTheDocument();
  });

  describe('summary line (MYK9-2380)', () => {
    const summary = () => screen.getByTestId('class-checklist-summary');

    it('starts collapsed: the count, the next step and its action on one line, no step rows', () => {
      renderBar({ collapsed: true });
      expect(screen.queryAllByRole('listitem')).toHaveLength(0);
      expect(within(summary()).getByText('1 of 7 done')).toBeVisible();
      expect(within(summary()).getByText('Next: Print paperwork')).toBeVisible();
      expect(screen.getByRole('button', { name: 'Show steps' })).toHaveAttribute(
        'aria-expanded',
        'false'
      );
    });

    it('the Next step action on the line opens the print records, like the step does', async () => {
      const { user } = renderBar({ collapsed: true });
      await user.click(
        within(summary()).getByRole('button', { name: 'Show print records: Print paperwork' })
      );
      expect(document.querySelector('details')!.open).toBe(true);
    });

    it('offers the Next step link on the line when that step opens a page', () => {
      renderBar({
        collapsed: true,
        paperwork: [
          { ...printable[0]!, state: 'current' },
          { ...printable[1]!, state: 'current' },
        ],
      });
      expect(within(summary()).getByText('Next: Scoring complete')).toBeVisible();
      const link = within(summary()).getByRole('link', {
        name: 'Open paper scoring: Scoring complete',
      });
      expect(new URL(link.getAttribute('href')!, 'https://x.test').pathname).toBe(
        '/scoring/classes/c1/entries'
      );
    });

    it('opens the start editor from the line when Class started is next, and returns focus to it', async () => {
      const { user } = renderBar({
        collapsed: true,
        source: { ...sourceClass, lifecycle: 'not-started', scoredCount: 0 },
        paperwork: [
          { ...printable[0]!, state: 'current' },
          { ...printable[1]!, state: 'current' },
        ],
      });
      const action = within(summary()).getByRole('button', {
        name: 'Set start time: Class started',
      });
      await user.click(action);
      expect(screen.getByLabelText('Start time for Novice Container')).toHaveFocus();
      await user.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(action).toHaveFocus();
    });

    it('names the Next step on a finished class but leaves the button to its results bar (MYK9-2693)', () => {
      renderBar({
        collapsed: true,
        source: {
          ...sourceClass,
          lifecycle: 'complete',
          scoredCount: 4,
          actualStart: '2026-07-20T14:00:00.000Z',
        },
        paperwork: printable.map(row =>
          row.reportId === 'check-in-sheet' || row.reportId === 'scoresheet'
            ? { ...row, state: 'current' as const }
            : row
        ),
      });
      expect(within(summary()).getByText('Next: Preliminary results')).toBeVisible();
      // One button for a finished class, below its scores (decision 9): none on the line.
      expect(
        within(summary()).queryByRole('button', { name: 'Open print preview: Preliminary results' })
      ).toBeNull();
      expect(screen.getByTestId('focused-class-results')).toBeInTheDocument();
    });

    it('opens a result sheet in the print panel from its expanded step (MYK9-2693)', async () => {
      const { user } = renderBar();
      await user.click(
        screen.getByRole('button', { name: /^Preliminary results, not done\. Open print preview$/ })
      );
      expect(await screen.findByText('Print Preliminary results')).toBeInTheDocument();
      expect(screen.queryByText('Print Result labels')).toBeNull();
    });

    it('returns focus to Show steps when an editor opened elsewhere closes and no step holds it', async () => {
      function Harness() {
        const [editing, setEditing] = useState<string | null>(null);
        return (
          <>
            <button type="button" onClick={() => setEditing('c1')}>
              Open start editor
            </button>
            <ClassChecklistSection
              showId="show-1"
              sourceClass={sourceClass}
              paperwork={printable}
              timeZone="America/New_York"
              onCommand={vi.fn()}
              printTrackingInUse={false}
              canManageShow
              trialDate="2026-07-20"
              editingStart={editing}
              onEditingStartChange={setEditing}
            />
          </>
        );
      }
      const { user } = render(<Harness />);
      await user.click(screen.getByRole('button', { name: 'Open start editor' }));
      await user.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(screen.getByRole('button', { name: 'Show steps' })).toHaveFocus();
    });

    it('says all done and offers no Next action when every step is done', () => {
      renderBar({
        collapsed: true,
        source: {
          ...sourceClass,
          lifecycle: 'complete',
          scoredCount: 4,
          actualStart: '2026-07-20T14:00:00.000Z',
          wrapUpStatus: 'signed-by-judge',
        },
        paperwork: printable.map(row => ({ ...row, state: 'current' as const })),
      });
      expect(within(summary()).getByText('all 7 done')).toBeVisible();
      expect(within(summary()).queryByRole('button', { name: /: / })).toBeNull();
    });

    it('expands to one row per step and collapses again', async () => {
      const { user } = renderBar({ collapsed: true });
      await user.click(screen.getByRole('button', { name: 'Show steps' }));
      expect(screen.getAllByRole('listitem')).toHaveLength(6);
      const toggle = screen.getByRole('button', { name: 'Hide steps' });
      expect(toggle).toHaveAttribute('aria-expanded', 'true');
      await user.click(toggle);
      expect(screen.queryAllByRole('listitem')).toHaveLength(0);
    });

    it('keeps every step reachable when expanded: statuses and actions', () => {
      renderBar();
      const items = screen.getAllByRole('listitem');
      expect(items).toHaveLength(6);
      expect(within(items[0]!).getByRole('button', { name: /^Print paperwork/ })).toBeVisible();
      expect(within(items[1]!).getByRole('button', { name: /^Class started/ })).toBeVisible();
      expect(within(items[2]!).getByRole('link', { name: /^Scoring complete/ })).toBeVisible();
      expect(within(items[3]!).getByRole('button', { name: /^Preliminary results/ })).toBeVisible();
      expect(within(items[4]!).getByRole('button', { name: /^Result labels/ })).toBeVisible();
      // Status only (MYK9-2693): the judge's initials are recorded on Results, per judge per day.
      expect(within(items[5]!).queryByRole('link')).toBeNull();
    });
  });

  describe('Print paperwork card', () => {
    const armband = (state: SecretaryCockpitPaperwork['state'] = 'unconfirmed') => ({
      ...sheet('armband-labels', 'Armband labels', '/print/armband-labels'),
      state,
    });
    const withState = (
      state: SecretaryCockpitPaperwork['state'],
      ...ids: string[]
    ): SecretaryCockpitPaperwork[] =>
      printable.map(row => (ids.includes(row.reportId) ? { ...row, state } : row));
    const card = (name: RegExp) => screen.getByRole('button', { name });
    const records = () => document.querySelector('details') as HTMLDetailsElement;

    it('is one card in the first sheet position naming its documents; the count stays x of 7', () => {
      renderBar({ paperwork: [armband(), ...printable] });
      const region = screen.getByRole('region', { name: 'Class checklist' });
      const first = within(region).getAllByRole('listitem')[0]!;
      expect(
        within(first).getByRole('button', {
          name: 'Print paperwork: armband labels, run order (check-in sheet), score sheets. Not done, 0 of 3 printed. Show print records',
        })
      ).toBeInTheDocument();
      expect(within(first).getAllByRole('button')).toHaveLength(1);
      expect(within(region).getByText('1 of 7 done')).toBeVisible();
    });

    it('counts only the documents this class has', () => {
      renderBar();
      expect(
        card(
          /^Print paperwork: run order \(check-in sheet\), score sheets\. Not done, 0 of 2 printed/
        )
      ).toBeVisible();
    });

    it('is done when everything is printed, partial when some is, and reprint when any is stale', () => {
      const { unmount } = renderBar({
        paperwork: [armband('current'), ...withState('current', 'check-in-sheet')],
      });
      expect(card(/2 of 3 printed/)).toBeVisible();
      unmount();
      const all = renderBar({
        paperwork: [armband('current'), ...withState('current', 'check-in-sheet', 'scoresheet')],
      });
      // Plain rows now (MYK9-2968): the state is in the icon and the name, not a tinted box.
      expect(card(/Done, 3 of 3 printed/)).toBeVisible();
      all.unmount();
      renderBar({ paperwork: [armband('current'), ...withState('stale', 'scoresheet')] });
      expect(card(/Needs reprint, 1 of 3 printed/)).toBeVisible();
    });

    it('says its state in the name for every state, and never shows unknown as not printed', () => {
      const unknown = (reportId: string, label: string) => ({
        ...sheet(reportId, label, `/print/${reportId}`),
        state: 'unknown' as const,
      });
      const named = (paperwork: SecretaryCockpitPaperwork[]) => {
        const view = renderBar({ paperwork });
        const name = screen
          .getByRole('button', { name: /^Print paperwork/ })
          .getAttribute('aria-label');
        view.unmount();
        return name;
      };
      const [checkIn, scores] = [printable[0]!, printable[1]!];
      expect(named([checkIn, scores])).toBe(
        'Print paperwork: run order (check-in sheet), score sheets. Not done, 0 of 2 printed. Show print records'
      );
      expect(
        named([
          { ...checkIn, state: 'current' },
          { ...scores, state: 'current' },
        ])
      ).toBe(
        'Print paperwork: run order (check-in sheet), score sheets. Done, 2 of 2 printed. Show print records'
      );
      expect(named([{ ...checkIn, state: 'stale' }, scores])).toBe(
        'Print paperwork: run order (check-in sheet), score sheets. Needs reprint, 0 of 2 printed. Show print records'
      );
      const allUnknown = [
        unknown('check-in-sheet', 'Check-in sheet'),
        unknown('scoresheet', 'Score sheets'),
      ];
      expect(named(allUnknown)).toBe(
        'Print paperwork: run order (check-in sheet), score sheets. Print status unknown. Show print records'
      );
      // Mixed known and unknown is still unknown.
      expect(named([{ ...checkIn, state: 'current' }, allUnknown[1]!])).toBe(
        'Print paperwork: run order (check-in sheet), score sheets. Print status unknown. Show print records'
      );
      // A reprint outranks unknown.
      expect(named([{ ...checkIn, state: 'stale' }, allUnknown[1]!])).toContain('Needs reprint');
    });

    it('reports expanded state and controls the records element', async () => {
      const { user } = renderBar({ paperwork: [armband(), ...printable] });
      const button = card(/^Print paperwork/);
      expect(button).toHaveAttribute('aria-expanded', 'false');
      expect(button.getAttribute('aria-controls')).toBe(records().id);
      await user.click(button);
      expect(button).toHaveAttribute('aria-expanded', 'true');
    });

    it('scrolls the opened records into view on every press', async () => {
      const scroll = vi.fn();
      const original = Element.prototype.scrollIntoView;
      Element.prototype.scrollIntoView = scroll;
      onTestFinished(() => {
        Element.prototype.scrollIntoView = original;
      });
      const { user } = renderBar({ paperwork: [armband(), ...printable] });
      await user.click(card(/^Print paperwork/));
      await user.click(card(/^Print paperwork/));
      expect(scroll).toHaveBeenCalledTimes(2);
      expect(scroll).toHaveBeenCalledWith({ block: 'nearest' });
      expect(scroll.mock.contexts[0]).toBe(records());
    });

    it('opens the print records and focuses their summary, without opening a print', async () => {
      const { user } = renderBar({ paperwork: [armband(), ...printable] });
      expect(records().open).toBe(false);
      await user.click(card(/^Print paperwork/));
      expect(records().open).toBe(true);
      expect(records().querySelector('summary')).toHaveFocus();
      expect(screen.queryByText(/^Print (Armband|Check-in|Run order|Score)/)).toBeNull();
      expect(screen.queryByText('Print selected sheets')).toBeNull();
      await user.click(records().querySelector('summary')!);
      expect(records().open).toBe(false);
    });

    it('lists armband labels, check-in sheet and score sheets first and together', async () => {
      const { user } = renderBar({ paperwork: [armband(), ...printable] });
      await user.click(card(/^Print paperwork/));
      const ticks = within(records())
        .getAllByRole('checkbox')
        .map(box => box.getAttribute('aria-label'));
      expect(ticks.slice(0, 3)).toEqual([
        'Select Armband labels to print',
        'Select Run order (check-in sheet) to print',
        'Select Score sheets to print',
      ]);
      // The result sheets print on their own from Results above: no tick box (MYK9-2693).
      expect(ticks).toHaveLength(3);
      expect(
        screen.queryByRole('checkbox', { name: 'Select Preliminary results to print' })
      ).not.toBeInTheDocument();
      // The armband labels are printable from the revealed record.
      await user.click(screen.getByRole('checkbox', { name: 'Select Armband labels to print' }));
      await user.click(screen.getByRole('button', { name: 'Print selected (1)' }));
      expect(await screen.findByText('Print Armband labels')).toBeInTheDocument();
    });

    it('carries the Next marker when it is the first step not done', () => {
      renderBar({ paperwork: [armband(), ...printable] });
      const next = card(/^Print paperwork/);
      expect(next).toHaveAttribute('aria-current', 'step');
      expect(within(next).getByText('Next')).toBeVisible();
    });

    it('closes again on a class change', async () => {
      const { user, rerender } = renderBar({ paperwork: [armband(), ...printable] });
      await user.click(card(/^Print paperwork/));
      expect(records().open).toBe(true);
      rerender(
        sectionFor(
          { ...sourceClass, id: 'c2', name: 'Other Class' },
          {
            paperwork: [armband(), ...printable],
          }
        )
      );
      expect(records().open).toBe(false);
      rerender(sectionFor(sourceClass, { paperwork: [armband(), ...printable] }));
      expect(records().open).toBe(false);
    });

    it('is plain status, not a button, when the class has none of the documents', () => {
      renderBar({ paperwork: [] });
      expect(screen.queryByRole('button', { name: /^Print paperwork/ })).toBeNull();
      expect(
        screen.getByRole('group', { name: /^Print paperwork, not done, Nothing to print yet/ })
      ).toBeInTheDocument();
    });

    it('describes an openable step to screen readers with its guidance (MYK9-2964)', () => {
      renderBar();
      const step = screen.getByRole('link', { name: /^Scoring complete/ });
      expect(step).toHaveAccessibleDescription(
        /Every dog scored.*Required for results · This class/
      );
    });

    it('says what each open step does and whether it is required (MYK9-2964)', () => {
      renderBar();
      const region = screen.getByRole('region', { name: 'Class checklist' });
      expect(
        within(region).getByText('Every dog scored, on a phone, tablet or paper.')
      ).toBeInTheDocument();
      expect(within(region).getAllByText('Optional · This class')).toHaveLength(2);
      expect(within(region).getByText('Required for results · This class')).toBeInTheDocument();
      expect(
        within(region).getByText("Required for closing out · Whole judge's day")
      ).toBeInTheDocument();
    });
  });

  it('keeps Other paperwork reachable under the bar, with its ticks and Print selected', async () => {
    const { user } = renderBar({
      paperwork: [...printable, sheet('armband-labels', 'Armband labels', '/print/armband-labels')],
    });
    await user.click(screen.getByText('Other paperwork and print records (5)'));
    await user.click(screen.getByRole('checkbox', { name: 'Select Armband labels to print' }));
    await user.click(screen.getByRole('button', { name: 'Print selected (1)' }));
    expect(await screen.findByText('Print Armband labels')).toBeInTheDocument();
  });
});

describe('class step bar readiness and blocked fix (MYK9-2982)', () => {
  const notBegun = fromPartial<SecretaryCockpitClass>({
    id: 'c1',
    trialId: 't1',
    name: 'Novice Container',
    lifecycle: 'not-started',
    entryCount: 4,
    runListCount: 4,
    entries: [],
    scoredCount: 0,
    registryId: 'AKC',
  });
  const printed = [
    { ...sheet('check-in-sheet', 'Check-in sheet', '/print/check-in-sheet'), state: 'current' },
    { ...sheet('scoresheet', 'Score sheets', '/print/scoresheet'), state: 'current' },
    sheet('results-sheet', 'Results', '/print/results-sheet'),
    sheet('result-labels', 'Result labels', '/print/result-labels'),
  ] as SecretaryCockpitPaperwork[];

  it('says the class is ready once the paperwork is printed and it has not begun', () => {
    renderBar({ source: notBegun, paperwork: printed, collapsed: true });
    expect(screen.getByTestId('class-milestone')).toHaveTextContent("You're ready for show day.");
  });

  it.each([
    ['paperwork still to print', notBegun, undefined],
    ['a scored dog', { ...notBegun, scoredCount: 1 }, printed],
    ['a recorded start', { ...notBegun, actualStart: '2026-07-20T14:00:00Z' }, printed],
    ['an unread lifecycle', { ...notBegun, lifecycle: null }, printed],
    ['unread counts', { ...notBegun, entryCount: null, scoredCount: null }, printed],
  ] as const)('does not say ready with %s', (_name, source, paperwork) => {
    renderBar({
      source: source as SecretaryCockpitClass,
      ...(paperwork && { paperwork: [...paperwork] }),
      collapsed: true,
    });
    expect(screen.queryByTestId('class-milestone')).toBeNull();
  });

  const empty = { ...notBegun, entryCount: 0, runListCount: 0 } as SecretaryCockpitClass;

  it('links a class with no entries to Entry Forms on that class', () => {
    renderBar({ source: empty, paperwork: [] });
    const link = screen.getByRole('link', { name: /Print paperwork.*Open Entry Forms/ });
    expect(link).toHaveAttribute('href', '/shows/show-1/entries?class=c1');
    expect(screen.getAllByText('No entries in this class yet').length).toBeGreaterThan(0);
  });

  it('names no link for someone who cannot manage the show', () => {
    renderBar({ source: empty, paperwork: [], canManageShow: false });
    expect(screen.queryByRole('link', { name: /Open Entry Forms/ })).toBeNull();
    expect(screen.getAllByText('No entries in this class yet').length).toBeGreaterThan(0);
  });

  it.each([
    ['pending entries on the run list', { ...notBegun, entryCount: 0, runListCount: 2 }],
    ['unknown counts', { ...notBegun, entryCount: null, scoredCount: null, runListCount: null }],
  ])('never says there are no entries for %s', (_name, source) => {
    renderBar({ source: source as SecretaryCockpitClass, paperwork: [] });
    expect(screen.queryByText('No entries in this class yet')).toBeNull();
    expect(screen.queryByRole('link', { name: /Open Entry Forms/ })).toBeNull();
  });
});
