/**
 * MYK9-3572: the AKC transfer form prints the show Secretary, so it must not download while that
 * name is unread, being re-read, or failed to read. The UKC change-entry form has no Secretary.
 */
import { describe, it, expect, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useAKCOfficialPdfAction } from '../useAKCOfficialPdfAction';
import type { ReportProps } from '@/lib/reports/types';

const read = {
  secretaryUnread: false,
  secretaryRead: { isError: false, hasData: true, fetchStatus: 'idle' },
};

const useEntryFormDataMock = vi.fn();
vi.mock('@/hooks/queries/useEntryFormData', () => ({
  useEntryFormData: (options: unknown) => {
    useEntryFormDataMock(options);
    return {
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
    };
  },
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

describe('AKC transfer form and the Secretary read', () => {
  const transfer = () => action('akc-scent-work-transfer-form', 'AKC');
  const given = (secretaryUnread: boolean, isError: boolean, fetchStatus = 'idle') =>
    Object.assign(read, {
      secretaryUnread,
      secretaryRead: { isError, hasData: fetchStatus !== 'paused', fetchStatus },
    });

  it('asks for the Secretary and downloads once it is read', () => {
    given(false, false);
    expect(transfer()?.disabled).toBe(false);
    expect(useEntryFormDataMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ withSecretary: true })
    );
    // The mock has no Secretary, so the settled read is genuinely missing one.
    expect(transfer()?.missingFieldLabels).toContain('Trial Secretary');
  });

  it('waits while the Secretary is being re-read, without calling it missing', () => {
    given(true, false, 'fetching');
    expect(transfer()?.disabled).toBe(true);
    expect(transfer()?.disabledReason).toBeUndefined();
    expect(transfer()?.missingFieldLabels).toEqual([]);
  });

  it('says so when the Secretary could not be read', () => {
    given(true, true);
    expect(transfer()?.disabled).toBe(true);
    expect(transfer()?.disabledReason).toBe(
      'The show Secretary could not be read. Reload the page to try again.'
    );
    expect(transfer()?.missingFieldLabels).toEqual([]);
  });

  it('says to reconnect when offline with no Secretary read yet', () => {
    given(true, false, 'paused');
    expect(transfer()?.disabled).toBe(true);
    expect(transfer()?.disabledReason).toBe(
      'You are offline. Reconnect to read the show Secretary.'
    );
  });
});

describe('UKC change-entry form', () => {
  it('neither reads nor waits for a Secretary it does not print', () => {
    Object.assign(read, {
      secretaryUnread: true,
      secretaryRead: { isError: true, hasData: false, fetchStatus: 'idle' },
    });
    expect(action('ukc-nosework-change-entry-form', 'UKC')?.disabled).toBe(false);
    expect(useEntryFormDataMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ withSecretary: false })
    );
  });
});
