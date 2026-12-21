/**
 * MYK9-3317: a report whose output is its entries has nothing to print when the selection holds
 * none, so Print is off and points at the preview's explanation. A zero-count summary, a flyer or
 * a blank steward form still prints. The preview is stubbed; the page's own wiring is under test.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Route, Routes } from 'react-router-dom';
import { render, screen } from '@/test/utils/testUtils';
import ReportsPage from '../index';
import { EMPTY_REPORT_NOTICE_ID } from '../reportEmptyState';

const state = vi.hoisted(() => ({
  entries: [] as unknown[],
  dataState: 'ready' as 'ready' | 'loading',
}));

vi.mock('@/hooks/useFastShowDetails', () => ({
  useFastShowDetails: () => ({
    show: { id: 'show-1', name: 'Fall Trial', startDate: '2026-04-12', endDate: '2026-04-13' },
    isLoading: false,
    isError: false,
    hasData: true,
  }),
}));

vi.mock('@/hooks/queries/useReportData', () => ({
  useReportData: () => ({
    show: { id: 'show-1', name: 'Fall Trial' },
    trials: [{ id: 'trial-1', trial_number: 1, date: '2026-04-12', registry_id: 'UKC' }],
    classes: [{ id: 'class-1', element: 'Container', level: 'Novice', trial_id: 'trial-1' }],
    entries: state.entries,
    dataState: state.dataState,
    isReady: state.dataState === 'ready',
    isLoading: state.dataState === 'loading',
    isError: false,
    refetch: vi.fn(),
  }),
}));

vi.mock('@/features/show-map/cockpit/useShowPaperworkPrints', () => ({
  useShowPaperworkPrints: () => ({ data: [], isLoading: false, isError: false, syncFailed: false }),
}));
vi.mock('../ReportPreview', () => ({
  ReportPreview: () => <div data-testid="report-preview">Preview</div>,
}));

const renderPage = (reportId: string) =>
  render(
    <Routes>
      <Route path="/shows/:showId/reports" element={<ReportsPage />} />
    </Routes>,
    { initialRoute: `/shows/show-1/reports?report=${reportId}` }
  );
const print = () => screen.getByRole('button', { name: 'Print' });

describe('ReportsPage Print on an empty selection (MYK9-3317)', () => {
  beforeEach(() => {
    state.entries = [];
    state.dataState = 'ready';
  });

  it.each([
    'check-in-sheet',
    'scoresheet',
    'results-sheet',
    'show-catalog',
    'show-entry-counts',
    'trial-entry-counts',
    'breed-entry-counts',
  ])('turns Print off for %s with no entries, and points it at the explanation', reportId => {
    renderPage(reportId);
    expect(print()).toBeDisabled();
    expect(print()).toHaveAttribute('aria-describedby', EMPTY_REPORT_NOTICE_ID);
  });

  it.each(['judge-entry-counts', 'ribbon-counts', 'show-flyer', 'steward-report'])(
    'keeps Print on for %s, which still says something with no entries',
    reportId => {
      renderPage(reportId);
      expect(print()).toBeEnabled();
    }
  );

  it('keeps Print on once the selection holds an entry', () => {
    state.entries = [{ id: 'entry-1', class_id: 'class-1' }];
    renderPage('check-in-sheet');
    expect(print()).toBeEnabled();
  });

  // Every dog withdrawn: each report decides with its own row predicate.
  it.each([
    ['check-in-sheet', true],
    ['results-sheet', true],
    ['result-catalog', true],
    ['scoresheet', true],
    ['show-catalog', false],
    ['show-entry-counts', false],
    ['trial-entry-counts', false],
    ['breed-entry-counts', false],
  ])('with only withdrawn dogs, Print for %s is enabled: %s', (reportId, listsWithdrawn) => {
    state.entries = [{ id: 'entry-1', class_id: 'class-1', entry_status: 'withdrawn' }];
    renderPage(reportId);
    if (listsWithdrawn) {
      expect(print()).toBeEnabled();
    } else {
      expect(print()).toBeDisabled();
      expect(print()).toHaveAttribute('aria-describedby', EMPTY_REPORT_NOTICE_ID);
    }
  });

  it('names the moved-only check-in selection in neutral words, not as withdrawn or pulled', () => {
    state.entries = [{ id: 'entry-1', class_id: 'class-1', entry_status: 'moved' }];
    renderPage('check-in-sheet');
    expect(print()).toBeDisabled();
    expect(screen.getByRole('status')).toHaveTextContent(
      'None of the dogs in this selection go on this report (for example withdrawn, moved or held), so there is nothing to print.'
    );
  });

  it('does not call a still-loading show empty', () => {
    state.dataState = 'loading';
    renderPage('check-in-sheet');
    expect(print()).not.toHaveAttribute('aria-describedby', EMPTY_REPORT_NOTICE_ID);
  });
});
