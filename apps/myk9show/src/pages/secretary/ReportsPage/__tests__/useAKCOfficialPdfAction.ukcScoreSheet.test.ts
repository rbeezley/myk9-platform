import { act, renderHook } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import type { ReportEntry, ReportProps } from '@/lib/reports/types';
import { createTestQueryClient } from '@/test/utils/testUtils';
import { useAKCOfficialPdfAction } from '../useAKCOfficialPdfAction';

const buildOfficialPdfBytes = vi.fn().mockResolvedValue(new Uint8Array());

vi.mock('@/features/organization-forms/officialPdfDownload', () => ({
  buildOfficialPdfBytes: (...args: unknown[]) => buildOfficialPdfBytes(...args),
}));
vi.mock('@/features/organization-forms/downloadPdf', () => ({ downloadPdfBytes: vi.fn() }));

function wrapper({ children }: { children: React.ReactNode }) {
  return React.createElement(QueryClientProvider, { client: createTestQueryClient() }, children);
}

const inClass = { id: 'e1', classId: 'c1' } as ReportEntry;
const elsewhere = { id: 'e2', classId: 'c2' } as ReportEntry;

const props: ReportProps = {
  showName: 'Demo Show',
  entries: [inClass, elsewhere],
  sortOrder: '',
  trial: { date: '2027-01-09', judgeName: '', trialNumber: '1', registryId: 'UKC' },
};

describe('UKC trial score sheet download (MYK9-3829)', () => {
  it.each([
    ['c1', [inClass]],
    ['all', [inClass, elsewhere]],
  ])('carries the dogs of the picked class (%s)', async (classId, entries) => {
    const { result } = renderHook(
      () =>
        useAKCOfficialPdfAction({
          reportType: 'ukc-nosework-trial-score-sheet',
          showId: 'show-1',
          showName: 'Demo Show',
          currentShowName: 'Demo Show',
          isDataReady: true,
          hasShow: true,
          trialId: 'trial-1',
          classId,
          dogId: 'all',
          officialPdfProps: props,
          officialClassPdfProps: null,
          ukcTrialReportContextLoading: false,
        }),
      { wrapper }
    );

    await act(async () => {
      await result.current!.onClick();
    });

    expect(buildOfficialPdfBytes).toHaveBeenLastCalledWith(expect.anything(), {
      ...props,
      entries,
    });
  });
});
