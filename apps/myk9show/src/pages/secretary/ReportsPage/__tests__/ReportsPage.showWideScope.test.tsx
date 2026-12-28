/** MYK9-3683: an event-wide money form reads the whole event, however the page was linked. */
import { describe, expect, it, vi } from 'vitest';
import { Route, Routes } from 'react-router-dom';
import { render } from '@/test/utils/testUtils';
import ReportsPage from '../index';

const reads = vi.hoisted(() => vi.fn());

vi.mock('@/hooks/useFastShowDetails', () => ({
  useFastShowDetails: () => ({
    show: { id: 'show-1', name: 'ASCA Trial', startDate: '2026-04-12', endDate: '2026-04-13' },
    isLoading: false,
    isError: false,
    hasData: true,
  }),
}));
vi.mock('@/hooks/queries/useReportData', () => ({
  useReportData: (options: { trialId: string; classId: string }) => {
    reads(options);
    return {
      show: { id: 'show-1', name: 'ASCA Trial' },
      trials: [],
      classes: [],
      entries: [],
      dataState: 'loading',
      isReady: false,
      isLoading: true,
      isError: false,
      refetch: vi.fn(),
    };
  },
}));
vi.mock('@/features/show-map/cockpit/useShowPaperworkPrints', () => ({
  useShowPaperworkPrints: () => ({ data: [], isLoading: false, isError: false, syncFailed: false }),
}));

describe('ReportsPage ASCA Gross Receipts', () => {
  it('reads every trial and class for a link scoped to one class', () => {
    render(
      <Routes>
        <Route path="/shows/:showId/reports" element={<ReportsPage />} />
      </Routes>,
      {
        initialRoute:
          '/shows/show-1/reports?report=asca-scent-detection-gross-receipts&trialId=trial-1&classId=class-1',
      }
    );

    expect(reads).toHaveBeenLastCalledWith(
      expect.objectContaining({ trialId: 'all', classId: 'all' })
    );
  });
});
