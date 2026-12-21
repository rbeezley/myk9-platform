/**
 * MYK9-3317: with the REAL preview, the element a disabled Print points at must exist in the DOM,
 * for an empty selection and for a foreign-registry report (whose notice has its own id).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Route, Routes } from 'react-router-dom';
import { render, screen } from '@/test/utils/testUtils';
import ReportsPage from '../index';
import { EMPTY_REPORT_NOTICE_ID } from '../reportEmptyState';
import { FOREIGN_REPORT_NOTICE_ID } from '../reportScopedRegistries';

const state = vi.hoisted(() => ({
  entries: [] as unknown[],
  dataState: 'ready' as 'ready' | 'loading',
  registry: 'UKC',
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
    trials: [{ id: 'trial-1', trial_number: 1, date: '2026-04-12', registry_id: state.registry }],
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

const renderPage = (reportId: string) =>
  render(
    <Routes>
      <Route path="/shows/:showId/reports" element={<ReportsPage />} />
    </Routes>,
    { initialRoute: `/shows/show-1/reports?report=${reportId}` }
  );

describe('ReportsPage disabled Print points at a notice that exists (MYK9-3317)', () => {
  beforeEach(() => {
    state.entries = [];
    state.dataState = 'ready';
    state.registry = 'UKC';
  });

  it('renders the empty notice the disabled Print describes', async () => {
    renderPage('check-in-sheet');
    const print = screen.getByRole('button', { name: 'Print' });
    expect(print).toBeDisabled();
    expect(print).toHaveAttribute('aria-describedby', EMPTY_REPORT_NOTICE_ID);
    expect(await screen.findByText('No entries found for this selection')).toBeInTheDocument();
    expect(document.getElementById(EMPTY_REPORT_NOTICE_ID)).not.toBeNull();
  });

  it('describes the foreign-registry notice, not the empty one, for a foreign report', async () => {
    renderPage('akc-judge-report');
    const print = screen.getByRole('button', { name: 'Print' });
    expect(print).toBeDisabled();
    expect(print).toHaveAttribute('aria-describedby', FOREIGN_REPORT_NOTICE_ID);
    expect(await screen.findByText(/is for another registry/)).toBeInTheDocument();
    expect(document.getElementById(FOREIGN_REPORT_NOTICE_ID)).not.toBeNull();
    expect(document.getElementById(EMPTY_REPORT_NOTICE_ID)).toBeNull();
  });
});
