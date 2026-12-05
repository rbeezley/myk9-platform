import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { createTestQueryClient } from '@/test/utils/testUtils';
import { formRead, formRow } from '@/components/reports/__tests__/formMoneyFixtures';
import { useHostedReportData } from '../useHostedReportData';

const fetchFormsMock = vi.fn();

vi.mock('@/features/financial/financialReportForms', () => ({
  fetchFinancialReportForms: (...args: unknown[]) => fetchFormsMock(...args),
  MoneyLinksRefusedError: class MoneyLinksRefusedError extends Error {},
}));
vi.mock('@/hooks/queries/useTrialOfficials', () => ({
  useTrialOfficials: () => ({ data: undefined, isError: false, fetchStatus: 'idle' }),
}));
vi.mock('@/hooks/queries/useEntryFormData', () => ({
  useEntryFormData: () => ({ readiness: {}, dogs: [], trials: [] }),
}));
vi.mock('../useWaitlistReportQuery', () => ({
  useWaitlistReportQuery: () => ({
    data: undefined,
    isLoading: false,
    isError: false,
    isPlaceholderData: false,
    fetchStatus: 'idle',
  }),
}));

function run(reportType: string) {
  const queryClient = createTestQueryClient();
  const wrapper = ({ children }: { children: React.ReactNode }) =>
    React.createElement(QueryClientProvider, { client: queryClient }, children);
  return renderHook(() => useHostedReportData({ reportType, showId: 'show-1' }), { wrapper });
}

describe('useHostedReportData form money (MYK9-2710)', () => {
  beforeEach(() => {
    fetchFormsMock.mockReset();
  });

  it('reads the show money for the Financial Report and is ready once it arrives', async () => {
    const read = formRead([formRow({ formId: 'f1', deskPaidCents: 2000 })]);
    fetchFormsMock.mockResolvedValue(read);
    const { result } = run('financial-report');

    expect(result.current.hostedState).toBe('loading');
    expect(result.current.formMoney?.isLoading).toBe(true);
    await waitFor(() => expect(result.current.hostedState).toBe('ready'));
    expect(fetchFormsMock).toHaveBeenCalledWith('show-1');
    expect(result.current.formMoney).toEqual({
      data: read,
      isLoading: false,
      isError: false,
      refused: false,
    });
  });

  it('settles a failed read as an error, so the report says it needs a connection', async () => {
    fetchFormsMock.mockRejectedValue(new Error('offline'));
    const { result } = run('financial-report');

    await waitFor(() => expect(result.current.hostedState).toBe('ready'));
    expect(result.current.formMoney).toEqual({
      data: formRead([]),
      isLoading: false,
      isError: true,
      refused: false,
    });
  });

  it('does not read money for a report that does not print it', () => {
    const { result } = run('results-sheet');

    expect(fetchFormsMock).not.toHaveBeenCalled();
    expect(result.current.formMoney).toBeUndefined();
  });
});
