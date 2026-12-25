/**
 * MYK9-3572: the transfer and change-entry forms print the show Secretary, so they must not
 * download while that name is unread, being re-read, or failed to read.
 */
import { describe, it, expect, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useAKCOfficialPdfAction } from '../useAKCOfficialPdfAction';
import type { ReportProps } from '@/lib/reports/types';

const read = {
  secretaryUnread: false,
  secretaryRead: { isError: false, hasData: true, fetchStatus: 'idle' },
};

vi.mock('@/hooks/queries/useEntryFormData', () => ({
  useEntryFormData: () => ({
    ...read,
    dogs: [
      {
        dogId: 'd1',
        callName: 'Rex',
        breed: 'Beagle',
        owner: {},
        entries: [{ id: 'e1', classId: 'c1', element: 'Interior', level: 'Novice' }],
      },
    ],
    secretary: null,
    trials: [],
    isLoading: false,
    isError: false,
  }),
}));

const propsFor = (registryId: 'AKC' | 'UKC'): ReportProps => ({
  showId: 'show-1',
  showName: 'Demo Show',
  entries: [],
  sortOrder: '',
  trial: { date: '2026-06-12', judgeName: 'Pat Judge', trialNumber: 'Trial 1', registryId },
});

function action(reportType: string, registryId: 'AKC' | 'UKC') {
  const { result } = renderHook(() =>
    useAKCOfficialPdfAction({
      reportType,
      showId: 'show-1',
      showName: 'Demo Show',
      currentShowName: 'Demo Show',
      isDataReady: true,
      hasShow: true,
      trialId: 'trial-1',
      classId: 'c1',
      dogId: 'd1',
      officialPdfProps: propsFor(registryId),
      officialClassPdfProps: propsFor(registryId),
      ukcTrialReportContextLoading: false,
    })
  );
  return result.current;
}

describe.each([
  ['akc-scent-work-transfer-form', 'AKC'],
  ['ukc-nosework-change-entry-form', 'UKC'],
] as const)('%s and the Secretary read', (reportType, registry) => {
  it('downloads once the Secretary is read', () => {
    Object.assign(read, { secretaryUnread: false, secretaryRead: { isError: false } });
    expect(action(reportType, registry)?.disabled).toBe(false);
  });

  it('waits while the Secretary is being re-read', () => {
    Object.assign(read, { secretaryUnread: true, secretaryRead: { isError: false } });
    expect(action(reportType, registry)?.disabled).toBe(true);
    expect(action(reportType, registry)?.disabledReason).toBeUndefined();
  });

  it('says so when the Secretary could not be read', () => {
    Object.assign(read, { secretaryUnread: true, secretaryRead: { isError: true } });
    expect(action(reportType, registry)?.disabled).toBe(true);
    expect(action(reportType, registry)?.disabledReason).toBe(
      'The show Secretary could not be read. Reload the page to try again.'
    );
  });

  it('says to reconnect when offline with no Secretary read yet', () => {
    Object.assign(read, {
      secretaryUnread: true,
      secretaryRead: { isError: false, hasData: false, fetchStatus: 'paused' },
    });
    expect(action(reportType, registry)?.disabled).toBe(true);
    expect(action(reportType, registry)?.disabledReason).toBe(
      'You are offline. Reconnect to read the show Secretary.'
    );
  });
});
