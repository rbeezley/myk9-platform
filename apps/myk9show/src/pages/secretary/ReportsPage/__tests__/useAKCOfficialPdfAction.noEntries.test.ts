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

describe('official PDF download on a trial with no entries (MYK9-3317)', () => {
  it.each(FILLED_FROM_ENTRIES)('turns %s off and says why', (reportType, registry) => {
    const result = action(reportType, propsFor(registry, []));
    expect(result?.disabled).toBe(true);
    expect(result?.disabledReason).toBe(
      'This form fills in from entries, and nobody has entered this selection yet.'
    );
  });

  // The AKC form counts withdrawals on their own line and the UKC report bills them, so an
  // all-withdrawn trial still has a form to file.
  it.each(FILLED_FROM_ENTRIES)(
    'keeps %s downloadable when every dog is withdrawn, pulled or absent',
    (reportType, registry) => {
      const result = action(
        reportType,
        propsFor(registry, [
          entry({ entryStatus: 'withdrawn' }),
          entry({ entryStatus: 'scratched' }),
          entry({ checkInStatus: 'pulled' }),
          entry({ resultText: 'absent' }),
        ])
      );
      expect(result?.disabled).toBe(false);
      expect(result?.disabledReason).toBeUndefined();
    }
  );

  it.each(FILLED_FROM_ENTRIES)(
    'turns %s off, with a plain reason, when every entry is a moved-from half',
    (reportType, registry) => {
      const result = action(reportType, propsFor(registry, [entry({ entryStatus: 'moved' })]));
      expect(result?.disabled).toBe(true);
      expect(result?.disabledReason).toBe(
        'None of the dogs in this selection go on this form, so there is nothing to fill in.'
      );
    }
  );

  it.each(FILLED_FROM_ENTRIES)('turns %s on once a live entry exists', (reportType, registry) => {
    const result = action(reportType, propsFor(registry, [entry({ entryStatus: 'confirmed' })]));
    expect(result?.disabled).toBe(false);
    expect(result?.disabledReason).toBeUndefined();
  });

  // An event with no runs still files its $0.00 form (MYK9-3683), from show-wide props.
  it('keeps asca-scent-detection-gross-receipts downloadable with no entries', () => {
    const props = {
      ...propsFor('ASCA', []),
      trial: undefined,
      allTrials: [{ id: 't1', date: '2026-06-12', trialNumber: '1', registryId: 'ASCA' }],
    } as unknown as ReportProps;
    expect(action('asca-scent-detection-gross-receipts', props)?.disabled).toBe(false);
  });

  it.each(STATIC_BLANKS)('keeps %s downloadable with no entries', (reportType, registry) => {
    const result = action(reportType, propsFor(registry, []));
    expect(result?.disabled).toBe(false);
  });
});
