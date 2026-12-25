import { describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { ReportProps } from '@/lib/reports/types';
import { useAKCOfficialPdfAction } from '../useAKCOfficialPdfAction';

const download = vi.fn();

vi.mock('@/features/organization-forms/downloadPdf', () => ({
  downloadPdfBytes: (...args: unknown[]) => download(...args),
}));
vi.mock('@/features/organization-forms/officialPdfDownload', () => ({
  buildOfficialPdfBytes: async () => new Uint8Array(1),
}));
vi.mock('@/hooks/queries/useEntryFormData', () => ({
  useEntryFormData: () => ({ dogs: [], trials: [], isLoading: false, isError: false }),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const cls = (id: string, judgeName: string) => ({
  id,
  trialId: 't1',
  element: 'Interior',
  level: 'Novice',
  judgeName,
});

const props: ReportProps = {
  showName: 'Fall Trial',
  sortOrder: '',
  entries: [],
  trial: { date: '2026-12-06', trialNumber: '1', registryId: 'AKC', judgeName: 'Multiple judges' },
  allClasses: [cls('a', 'Anthony Ginter'), cls('b', 'Pat Donovan')],
};

describe("downloading the AKC Judge's Report (MYK9-3514)", () => {
  it('saves one named file for each judge', async () => {
    const { result } = renderHook(() =>
      useAKCOfficialPdfAction({
        reportType: 'akc-judge-report',
        showId: 'show-1',
        showName: 'Fall Trial',
        currentShowName: 'Fall Trial',
        isDataReady: true,
        hasShow: true,
        trialId: 't1',
        classId: 'all',
        dogId: 'all',
        officialPdfProps: props,
        officialClassPdfProps: null,
        ukcTrialReportContextLoading: false,
      })
    );

    await act(async () => {
      await result.current!.onClick();
    });

    expect(download.mock.calls.map(call => call[1])).toEqual([
      'akc-judge-report-1-Anthony-Ginter.pdf',
      'akc-judge-report-1-Pat-Donovan.pdf',
    ]);
  });
});
