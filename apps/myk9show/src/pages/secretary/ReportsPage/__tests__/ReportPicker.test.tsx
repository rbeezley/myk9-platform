import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@/test/utils/testUtils';
import userEvent from '@testing-library/user-event';

import { AFTER_SHOW_REPORTS } from '@/features/show-map/cockpit/trialPacket/afterShowReports';
import { reportRegistry } from '@/lib/reports/reportRegistry';
import type { ShowTimePhase } from '@/lib/reports/reportPhaseOrder';
import { buildClassPaperworkMap } from '@/features/show-map/cockpit/buildClassPaperworkMap';

import { ReportPicker, type ReportPickerProps } from '../ReportPicker';
import { describeReportScope, REPORT_WHY, REPORTS_ALSO_ON_SHOW_DESK } from '../reportCardCopy';

const akcTrials = [
  { id: 'trial-1', name: 'Fri 1', trial_number: 'Trial 1', date: '2026-04-12', registry_id: 'AKC' },
  { id: 'trial-2', name: 'Fri 2', trial_number: 'Trial 2', date: '2026-04-12', registry_id: 'AKC' },
];
const withRegistry = (registry: string) => akcTrials.map(t => ({ ...t, registry_id: registry }));

function renderPicker(overrides: Partial<ReportPickerProps> = {}) {
  const props: ReportPickerProps = {
    reportType: 'check-in-sheet',
    trialId: 'all',
    trials: akcTrials,
    favoriteIds: new Set(),
    onToggleFavorite: vi.fn(),
    onSelect: vi.fn(),
    ...overrides,
  };
  return { props, ...render(<ReportPicker {...props} />) };
}

function cardIds(): string[] {
  return screen.getAllByTestId('report-card').map(el => el.getAttribute('data-report-id') ?? '');
}
const card = (id: string) => document.querySelector<HTMLElement>(`[data-report-id="${id}"]`)!;
const search = () => screen.getByRole('searchbox', { name: 'Search all reports' });
const moreButton = () => screen.getByRole('button', { name: /^More reports/ });

describe('ReportPicker (MYK9-3251)', () => {
  describe('every eligible report is reachable', () => {
    it('lists each registered report exactly once when the catalog is unscoped', () => {
      renderPicker({ trials: [] });
      const ids = cardIds();
      expect(ids).toHaveLength(reportRegistry.length);
      expect(new Set(ids).size).toBe(reportRegistry.length);
    });

    it('has exactly 43 reports, in the phase buckets of MYK9-630', () => {
      expect(reportRegistry).toHaveLength(43);
      const sizes: Record<string, number> = {};
      for (const report of reportRegistry) sizes[report.phase] = (sizes[report.phase] ?? 0) + 1;
      expect(sizes).toEqual({ before: 17, during: 11, after: 14, anytime: 1 });
    });

    it('never hides a report in any show phase', () => {
      for (const phase of ['before', 'during', 'after', 'unknown'] as ShowTimePhase[]) {
        const { unmount } = renderPicker({ trials: [], showPhase: phase });
        expect(cardIds(), `phase ${phase}`).toHaveLength(reportRegistry.length);
        unmount();
      }
    });
  });

  describe('everyday groups', () => {
    const headings = () =>
      screen.getAllByRole('heading', { level: 2 }).map(heading => heading.textContent ?? '');

    it.each(['unknown', 'before', 'during', 'after'] as const)(
      'keeps the same group order for a %s show',
      phase => {
        renderPicker({ showPhase: phase });
        expect(headings()).toEqual(['Before', 'During', 'Results', 'After the show', 'Financials']);
      }
    );

    it.each([
      ['before', 'Before'],
      ['during', 'During'],
      ['after', 'Results', 'After the show'],
    ] as const)('marks only the groups for a %s show as Now', (phase, ...groups) => {
      renderPicker({ showPhase: phase });
      expect(screen.getAllByText('Now')).toHaveLength(groups.length);
      for (const group of groups) {
        expect(within(screen.getByRole('region', { name: group })).getByText('Now')).toBeVisible();
      }
    });

    it('marks nothing as Now when the show phase is unknown', () => {
      renderPicker();
      expect(screen.queryByText('Now')).not.toBeInTheDocument();
    });

    it('shows the everyday reports, the packet first, for an AKC show, in their groups', () => {
      renderPicker();
      const idsIn = (group: string) =>
        within(screen.getByRole('region', { name: group }))
          .getAllByTestId('report-card')
          .map(el => el.getAttribute('data-report-id'));
      expect(idsIn('Before')).toEqual([
        'before-trial-packet',
        'show-catalog',
        'armband-labels',
        'judges-schedule',
        'show-flyer',
      ]);
      expect(idsIn('During')).toEqual(['check-in-sheet', 'scoresheet']);
      expect(idsIn('Results')).toEqual([
        'results-sheet',
        'result-labels',
        'result-catalog',
        'high-in-trial',
      ]);
      expect(idsIn('After the show')).toEqual([
        'trial-secretary-certification',
        'trial-secretary-report',
        'judges-certification',
        'trial-chairman-report',
        'akc-judge-report',
      ]);
      expect(idsIn('Financials')).toEqual(['financial-report']);
    });

    it('swaps in the ASCA High in Trial for an ASCA show and drops it for UKC', () => {
      const { unmount } = renderPicker({ trials: withRegistry('ASCA') });
      expect(cardIds()).toContain('asca-high-in-trial');
      expect(cardIds()).not.toContain('high-in-trial');
      unmount();
      renderPicker({ trials: withRegistry('UKC') });
      expect(cardIds()).not.toContain('high-in-trial');
      expect(cardIds()).not.toContain('asca-high-in-trial');
    });
  });

  describe('required reports (MYK9-3810)', () => {
    it.each(Object.entries(AFTER_SHOW_REPORTS))(
      'keeps every report a %s show must produce out of More reports',
      (registry, { reports, forms }) => {
        renderPicker({ trials: withRegistry(registry) });
        for (const id of [...reports, ...forms]) {
          expect(card(id), id).not.toBeNull();
          expect(card(id).closest('#report-more-groups'), id).toBeNull();
        }
      }
    );
  });

  describe('More reports', () => {
    it('counts only the optional reports and blank forms: 12 for an AKC show', () => {
      renderPicker();
      expect(moreButton()).toHaveAccessibleName('More reports & AKC forms (12)');
      expect(moreButton()).toHaveAttribute('aria-expanded', 'false');
      expect(card('ribbon-counts').closest('#report-more-groups')).toHaveClass('hidden');
    });

    it('groups the four entry counts together and leads Other reports with Ribbon Counts', async () => {
      renderPicker();
      await userEvent.click(moreButton());
      const counts = within(screen.getByRole('region', { name: 'Entry counts' }))
        .getAllByTestId('report-card')
        .map(el => el.getAttribute('data-report-id'));
      expect(counts).toEqual([
        'show-entry-counts',
        'trial-entry-counts',
        'breed-entry-counts',
        'judge-entry-counts',
      ]);
      const others = within(screen.getByRole('region', { name: 'Other reports' })).getAllByTestId(
        'report-card'
      );
      expect(others[0]).toHaveAttribute('data-report-id', 'ribbon-counts');
    });

    it('opens on its own when the selected report is inside it, as a deep link does', () => {
      renderPicker({ reportType: 'waitlist-report' });
      expect(moreButton()).toHaveAttribute('aria-expanded', 'true');
      expect(card('waitlist-report').closest('#report-more-groups')).not.toHaveClass('hidden');
    });

    it('names each registry in a mixed show', () => {
      renderPicker({ trials: [akcTrials[0]!, { ...akcTrials[1]!, registry_id: 'UKC' }] });
      expect(moreButton()).toHaveAccessibleName(/^More reports & AKC, UKC forms \(\d+\)$/);
    });
  });

  describe('registry scoping', () => {
    it('shows no UKC or ASCA report anywhere for an AKC-only show', () => {
      renderPicker();
      const ids = cardIds();
      const foreign = reportRegistry.filter(r => r.registryId === 'UKC' || r.registryId === 'ASCA');
      expect(foreign.length).toBeGreaterThan(0);
      for (const report of foreign) expect(ids).not.toContain(report.id);
      expect(ids).toContain('akc-scent-work-entry-form');
    });

    it('shows no AKC form for a UKC-only show', () => {
      renderPicker({ trials: withRegistry('UKC') });
      const ids = cardIds();
      for (const report of reportRegistry.filter(r => r.registryId === 'AKC')) {
        expect(ids).not.toContain(report.id);
      }
      expect(ids).toContain('ukc-nosework-entry-form');
    });

    it('lists the setup cheat sheet for the show registry only, never for ASCA (MYK9-1078)', () => {
      const sheetIds = ['ukc-nosework-setup-cheat-sheet', 'akc-scent-work-setup-cheat-sheet'];
      const idsFor = (registry: string) => {
        const { unmount } = renderPicker({ trials: withRegistry(registry) });
        const ids = cardIds();
        unmount();
        return ids.filter(id => sheetIds.includes(id));
      };
      expect(idsFor('UKC')).toEqual(['ukc-nosework-setup-cheat-sheet']);
      expect(idsFor('AKC')).toEqual(['akc-scent-work-setup-cheat-sheet']);
      expect(idsFor('ASCA')).toEqual([]);
    });

    it('fails open to the full catalog when a trial carries an unknown registry value', () => {
      renderPicker({ trials: [{ ...akcTrials[0]!, registry_id: 'NOT-A-REGISTRY' }] });
      expect(cardIds()).toHaveLength(reportRegistry.length);
    });

    it('keeps a deep-linked out-of-scope report as its own row, and nowhere else', async () => {
      renderPicker({
        reportType: 'ukc-nosework-entry-form',
        favoriteIds: new Set(['ukc-nosework-entry-form']),
      });
      const retained = screen.getByRole('region', { name: 'Opened from a link' });
      expect(within(retained).getAllByTestId('report-card')).toHaveLength(1);
      expect(cardIds().filter(id => id === 'ukc-nosework-entry-form')).toHaveLength(1);
      expect(cardIds()).not.toContain('asca-scent-detection-entry-form');
      // Not counted, not a favorite here, not a search hit.
      expect(moreButton()).toHaveAccessibleName('More reports & AKC forms (12)');
      expect(screen.getByRole('button', { name: 'My favorites (0)' })).toBeInTheDocument();
      await userEvent.type(search(), 'UKC Nosework');
      expect(screen.queryAllByTestId('report-card')).toHaveLength(0);
    });
  });

  describe('search', () => {
    it('finds the run order sheet by her own words', async () => {
      renderPicker({ reportType: 'scoresheet', trials: [] });
      await userEvent.type(search(), 'run order');
      expect(cardIds()).toEqual(['check-in-sheet']);
    });

    it.each([
      ['score sheets', 'scoresheet', true],
      ['per class', 'check-in-sheet', false],
      ['owe', 'financial-report', true],
    ])('finds a report by "%s"', async (words, id, narrows) => {
      renderPicker({ trials: [] });
      await userEvent.type(search(), words);
      expect(cardIds()).toContain(id);
      // "per class" is a scope many reports share; the others must narrow the list.
      if (narrows) expect(cardIds()).not.toContain('armband-labels');
      expect(screen.queryByRole('status')).toBeNull();
    });

    it('finds a collapsed report without opening anything, and lists each match once', async () => {
      renderPicker();
      await userEvent.type(search(), 'waitlist');
      expect(cardIds()).toEqual(['waitlist-report']);
      expect(screen.queryByRole('button', { name: /^More reports/ })).not.toBeInTheDocument();
    });

    it('finds the Financial Report by its trial view old name', async () => {
      renderPicker();
      await userEvent.type(search(), 'trial financials');
      expect(cardIds()).toEqual(['financial-report']);
    });

    it('never finds a report the show cannot use', async () => {
      renderPicker({ trials: withRegistry('UKC') });
      await userEvent.type(search(), 'AKC');
      const ids = screen
        .queryAllByTestId('report-card')
        .map(el => el.getAttribute('data-report-id'));
      const akcIds = reportRegistry.filter(r => r.registryId === 'AKC').map(r => r.id);
      expect(ids.filter(id => akcIds.includes(id ?? ''))).toEqual([]);
    });

    it('says so when nothing matches, and clearing restores the list as it was', async () => {
      renderPicker();
      await userEvent.click(moreButton());
      await userEvent.type(search(), 'zzzz');
      expect(screen.getByRole('status')).toHaveTextContent('No report matches "zzzz".');
      expect(screen.queryAllByTestId('report-card')).toHaveLength(0);
      await userEvent.clear(search());
      expect(moreButton()).toHaveAttribute('aria-expanded', 'true');
    });
  });

  describe('favorites', () => {
    it('labels each star and reports its pressed state', async () => {
      const { props } = renderPicker({ favoriteIds: new Set(['scoresheet']) });
      const star = within(card('scoresheet')).getByRole('button', {
        name: 'Remove Score Sheet from favorites',
      });
      expect(star).toHaveAttribute('aria-pressed', 'true');
      const add = within(card('show-flyer')).getByRole('button', {
        name: 'Add Show Flyer to favorites',
      });
      expect(add).toHaveAttribute('aria-pressed', 'false');
      await userEvent.click(add);
      expect(props.onToggleFavorite).toHaveBeenCalledWith('show-flyer');
      expect(props.onSelect).not.toHaveBeenCalled();
    });

    it('filters the same list, in its own order, including a favorite inside More reports', async () => {
      renderPicker({ favoriteIds: new Set(['ribbon-counts', 'scoresheet', 'show-catalog']) });
      await userEvent.click(screen.getByRole('button', { name: 'My favorites (3)' }));
      expect(cardIds()).toEqual(['show-catalog', 'scoresheet', 'ribbon-counts']);
      await userEvent.click(screen.getByRole('button', { name: 'All reports' }));
      expect(cardIds().length).toBeGreaterThan(3);
    });

    it('hides a favorite this show cannot use without forgetting it', async () => {
      const { props } = renderPicker({
        trials: withRegistry('UKC'),
        favoriteIds: new Set(['high-in-trial']),
      });
      await userEvent.click(screen.getByRole('button', { name: 'My favorites (0)' }));
      expect(screen.queryAllByTestId('report-card')).toHaveLength(0);
      expect(screen.getByText(/None of your favorites apply to this show/)).toBeInTheDocument();
      expect(props.onToggleFavorite).not.toHaveBeenCalled();
    });

    it('explains how to add a favorite when there are none', async () => {
      renderPicker();
      await userEvent.click(screen.getByRole('button', { name: 'My favorites (0)' }));
      expect(screen.getByText(/No favorites yet/)).toBeInTheDocument();
    });

    it('searches the whole library even while showing favorites', async () => {
      renderPicker({ favoriteIds: new Set(['scoresheet']) });
      await userEvent.click(screen.getByRole('button', { name: 'My favorites (1)' }));
      await userEvent.type(search(), 'ribbon');
      expect(cardIds()).toEqual(['ribbon-counts']);
    });
  });

  describe('rows', () => {
    it('names the report once, with no repeated action, reason or Show Desk link', () => {
      renderPicker();
      const row = card('check-in-sheet');
      expect(within(row).getAllByRole('button')[0]).toHaveAccessibleName(
        'Run order (check-in sheet)'
      );
      expect(row).not.toHaveTextContent(REPORT_WHY['check-in-sheet']!);
      expect(within(row).queryByRole('link')).not.toBeInTheDocument();
    });

    it('marks the open report as the current item, with a check, and no other row', () => {
      renderPicker();
      const open = within(card('check-in-sheet')).getAllByRole('button')[0]!;
      expect(open).toHaveAttribute('aria-current', 'true');
      expect(open).not.toHaveAttribute('aria-pressed');
      expect(open.querySelector('svg.lucide-check')).not.toBeNull();
      expect(screen.queryByText('Selected')).not.toBeInTheDocument();

      const others = cardIds().filter(id => id !== 'check-in-sheet');
      expect(others.length).toBeGreaterThan(0);
      for (const id of others) {
        const button = within(card(id)).getAllByRole('button')[0]!;
        expect(button).not.toHaveAttribute('aria-current');
        expect(button.querySelector('svg.lucide-check')).toBeNull();
      }
    });

    it('shows a status chip only for reports that have one', () => {
      renderPicker({
        printChips: { 'check-in-sheet': { label: '3 of 8 printed', tone: 'warning' } },
      });
      const chips = screen.getAllByTestId('report-card-status');
      expect(chips).toHaveLength(1);
      expect(chips[0]).toHaveTextContent('3 of 8 printed');
      expect(within(card('check-in-sheet')).getByTestId('report-card-status')).toBe(chips[0]);
    });

    it('selects a report when its row is pressed', async () => {
      const { props } = renderPicker();
      await userEvent.click(within(card('results-sheet')).getByText('Results Sheet'));
      expect(props.onSelect).toHaveBeenCalledWith('results-sheet');
    });
  });
});

describe('report card copy', () => {
  it('has a reason for every registered report and none for a report that does not exist', () => {
    const ids = reportRegistry.map(r => r.id).sort();
    expect(Object.keys(REPORT_WHY).sort()).toEqual(ids);
    for (const text of Object.values(REPORT_WHY)) expect(text.trim().length).toBeGreaterThan(10);
  });

  it('describes scope in words', () => {
    expect(describeReportScope({ scopes: ['show'] })).toBe('Whole show');
    expect(describeReportScope({ scopes: ['trial'] })).toBe('Per trial');
    expect(describeReportScope({ scopes: ['show', 'trial'], supportsDogFilter: true })).toBe(
      'Whole show or per trial or per dog'
    );
  });

  it('claims on Overview exactly the reports its class paperwork offers', () => {
    // Behavior, not source text: build the Overview's per-class paperwork for a class that has
    // an entry, and read which reports it offers.
    const classRow = {
      id: 'class-1',
      trial_id: 'trial-1',
      element: 'Buried',
      level: 'Novice',
      section: '',
      status: 'scheduled',
      judge_name: 'Pat',
    };
    const entry = {
      id: 'entry-1',
      class_id: 'class-1',
      dog_id: 'dog-1',
      armband: 101,
      run_order: 1,
      check_in_status: 'checked-in',
      result_status: null,
      final_placement: null,
      search_time_seconds: null,
      total_faults: null,
      dog: { call_name: 'Star' },
      handler_person: { first_name: 'Sarah', last_name: 'Johnson' },
    };
    const map = buildClassPaperworkMap({
      assignedJudges: [],
      showId: 'show-1',
      classes: [classRow] as never,
      trials: [{ id: 'trial-1', trialDate: '2026-04-12' }],
      entries: [entry] as never,
      records: [],
      returnTo: '/shows/show-1',
    });
    const offered = (map.get('class-1') ?? []).map(item => item.reportId);
    expect(new Set(offered)).toEqual(REPORTS_ALSO_ON_SHOW_DESK);
  });
});

describe('report registry names', () => {
  // Pinned so a copy-pasted name (MYK9-1033 audited for this) reds here. Each name below was
  // checked against the report's own title in its component.
  const EXPECTED_NAMES: Record<string, string> = {
    'before-trial-packet': 'Before-trial packet',
    'check-in-sheet': 'Check-in Sheet',
    scoresheet: 'Score Sheet',
    'results-sheet': 'Results Sheet',
    'show-flyer': 'Show Flyer',
    'akc-scent-work-entry-form': 'AKC Scent Work Entry Form',
    'akc-scent-work-transfer-form': 'AKC Scent Work Transfer Form',
    'high-in-trial': 'AKC High in Trial',
    'asca-high-in-trial': 'ASCA High in Trial',
    'ukc-nosework-entry-form': 'UKC Nosework Entry Form',
    'ukc-nosework-change-entry-form': 'UKC Nosework Change Entry Form',
    'ukc-nosework-judges-book-element': 'UKC Nosework Judges Book: Element Trial',
    'ukc-nosework-judges-book-handler-discrimination':
      'UKC Nosework Judges Book: Handler Discrimination',
    'ukc-nosework-trial-score-sheet': 'UKC Nosework Trial Score Sheet',
    'ukc-nosework-trial-report': 'UKC Nosework Trial Report',
    'asca-scent-detection-entry-form': 'ASCA Scent Detection Entry Form',
    'asca-scent-detection-trial-report': 'ASCA Scent Detection Trial Report',
    'asca-scent-detection-trial-roster': 'ASCA Scent Detection Trial Roster',
    'asca-scent-detection-score-sheet': 'ASCA Scent Detection Score Sheet',
    'asca-scent-detection-gross-receipts': 'ASCA Scent Detection Gross Receipts Report',
    'asca-scent-detection-post-event-evaluation': 'ASCA Scent Detection Post-Event Evaluation',
    'armband-labels': 'Armband Labels',
    'show-catalog': 'Show Catalog',
    'result-catalog': 'Result Catalog',
    'judges-schedule': "Judge's Schedule",
    'trial-secretary-report': 'AKC Trial Secretary Report',
    'judges-certification': "AKC Judge's Certification Report",
    'trial-chairman-report': 'AKC Trial Chairman Report',
    'financial-report': 'Financial Report',
    'show-entry-counts': 'Show Entry Counts',
    'trial-entry-counts': 'Trial Entry Counts',
    'breed-entry-counts': 'Breed Entry Counts',
    'judge-entry-counts': 'Judge Entry Counts',
    'ribbon-counts': 'Ribbon Counts',
    'waitlist-report': 'Waitlist Report',
    'steward-report': "Steward's Report",
    'result-labels': 'Result labels',
    'akc-judge-report': "AKC Judge's Report",
    'trial-secretary-certification': 'AKC Trial Secretary Certification',
    'judge-supply-checklist': 'Judge Supply Checklists',
    'hospitality-plan': 'Hospitality plan',
    'ukc-nosework-setup-cheat-sheet': 'UKC Judge Setup Cheat Sheet',
    'akc-scent-work-setup-cheat-sheet': 'AKC Judge Setup Cheat Sheet',
  };

  it('gives every report its own name', () => {
    expect(Object.fromEntries(reportRegistry.map(r => [r.id, r.name]))).toEqual(EXPECTED_NAMES);
  });

  it('never repeats a name', () => {
    const names = reportRegistry.map(r => r.name);
    expect(new Set(names).size).toBe(names.length);
  });
});
