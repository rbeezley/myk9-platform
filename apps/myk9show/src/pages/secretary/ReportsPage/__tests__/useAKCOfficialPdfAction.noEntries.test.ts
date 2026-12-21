/**
 * MYK9-3317: a registry form filled from entries must not download as a form with no dogs on it,
 * while a static blank (judges book, score sheet, entry form, post-event evaluation) still does.
 */
import { describe, it, expect } from 'vitest';
import { renderHook } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { createTestQueryClient } from '@/test/utils/testUtils';
import { useAKCOfficialPdfAction } from '../useAKCOfficialPdfAction';
import type { ReportEntry, ReportProps } from '@/lib/reports/types';

function createWrapper() {
  const queryClient = createTestQueryClient();
  return ({ children }: { children: React.ReactNode }) =>
    React.createElement(QueryClientProvider, { client: queryClient }, children);
}

const entry = (fields: Partial<ReportEntry>) => ({ id: 'e1', ...fields }) as ReportEntry;

const propsFor = (registryId: 'AKC' | 'UKC' | 'ASCA', entries: ReportEntry[]): ReportProps => ({
  showId: 'show-1',
  showName: 'Demo Show',
  entries,
  sortOrder: '',
  trial: { date: '2026-06-12', judgeName: 'Pat Judge', trialNumber: 'Trial 1', registryId },
});

function action(reportType: string, props: ReportProps) {
  const { result } = renderHook(
    () =>
      useAKCOfficialPdfAction({
        reportType,
        showId: 'show-1',
        showName: 'Demo Show',
        currentShowName: 'Demo Show',
        isDataReady: true,
        hasShow: true,
        trialId: 'trial-1',
        classId: 'all',
        dogId: 'all',
        officialPdfProps: props,
        officialClassPdfProps: null,
        ukcTrialReportContextLoading: false,
      }),
    { wrapper: createWrapper() }
  );
  return result.current;
}

const FILLED_FROM_ENTRIES = [
  ['ukc-nosework-trial-report', 'UKC'],
  ['asca-scent-detection-gross-receipts', 'ASCA'],
  ['trial-secretary-report', 'AKC'],
] as const;

const STATIC_BLANKS = [
  ['ukc-nosework-judges-book-element', 'UKC'],
  ['ukc-nosework-trial-score-sheet', 'UKC'],
  ['asca-scent-detection-entry-form', 'ASCA'],
  ['asca-scent-detection-trial-roster', 'ASCA'],
  ['asca-scent-detection-score-sheet', 'ASCA'],
  ['asca-scent-detection-post-event-evaluation', 'ASCA'],
] as const;

describe('official PDF download on a trial with no live entries (MYK9-3317)', () => {
  it.each(FILLED_FROM_ENTRIES)('turns %s off and says why', (reportType, registry) => {
    const result = action(reportType, propsFor(registry, []));
    expect(result?.disabled).toBe(true);
    expect(result?.disabledReason).toBe(
      'This form fills in from entries, and this selection has none yet.'
    );
  });

  it('counts a withdrawn entry as none', () => {
    const result = action(
      'ukc-nosework-trial-report',
      propsFor('UKC', [entry({ entryStatus: 'withdrawn' }), entry({ checkInStatus: 'pulled' })])
    );
    expect(result?.disabled).toBe(true);
  });

  it.each(FILLED_FROM_ENTRIES)('turns %s on once a live entry exists', (reportType, registry) => {
    const result = action(reportType, propsFor(registry, [entry({ entryStatus: 'confirmed' })]));
    expect(result?.disabled).toBe(false);
    expect(result?.disabledReason).toBeUndefined();
  });

  it.each(STATIC_BLANKS)('keeps %s downloadable with no entries', (reportType, registry) => {
    const result = action(reportType, propsFor(registry, []));
    expect(result?.disabled).toBe(false);
  });
});
