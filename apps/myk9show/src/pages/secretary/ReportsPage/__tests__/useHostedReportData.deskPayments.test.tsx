import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { createTestQueryClient } from '@/test/utils/testUtils';
import { formRead, formRow } from '@/components/reports/__tests__/formMoneyFixtures';
import type { DeskPaymentTally } from '@/features/payments/deskPayments/deskPaymentTally';
import { useHostedReportData } from '../useHostedReportData';

const fetchFormsMock = vi.fn();
const tally = vi.hoisted(() => ({
  value: { status: 'loading' } as DeskPaymentTally,
  loading: { status: 'loading' } as DeskPaymentTally,
}));

vi.mock('@/features/financial/financialReportForms', () => ({
  fetchFinancialReportForms: (...args: unknown[]) => fetchFormsMock(...args),
  MoneyLinksRefusedError: class MoneyLinksRefusedError extends Error {},
}));
vi.mock('@/features/payments/deskPayments/useShowDeskPaymentTally', () => ({
  useShowDeskPaymentTally: (showId: string | undefined) =>
    // One loading object, as the real hook returns: a new one each render would loop.
    showId ? tally.value : tally.loading,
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

const WAITING: DeskPaymentTally = {
  status: 'ready',
  waiting: 1,
  needsAction: 0,
  amount: 25,
  others: 0,
};
const NONE: DeskPaymentTally = {
  status: 'ready',
  waiting: 0,
  needsAction: 0,
  amount: 0,
  others: 0,
};

describe('useHostedReportData payments saved on this device (MYK9-2480)', () => {
  beforeEach(() => {
    fetchFormsMock.mockReset();
    tally.value = WAITING;
  });

  it('hands the Financial Report the device tally', async () => {
    fetchFormsMock.mockResolvedValue(formRead([]));
    const { result } = run('financial-report');
    await waitFor(() => expect(result.current.hostedState).toBe('ready'));
    expect(result.current.deskPaymentsOnDevice).toBe(WAITING);
  });

  it('reads the money again, and holds Print, when a saved payment leaves the device', async () => {
    fetchFormsMock.mockResolvedValueOnce(formRead([]));
    const { result, rerender } = run('financial-report');
    await waitFor(() => expect(result.current.hostedState).toBe('ready'));
    expect(fetchFormsMock).toHaveBeenCalledTimes(1);

    let answer: (value: unknown) => void = () => {};
    fetchFormsMock.mockReturnValueOnce(new Promise(resolve => (answer = resolve)));
    tally.value = NONE;
    rerender();

    await waitFor(() => expect(fetchFormsMock).toHaveBeenCalledTimes(2));
    expect(result.current.hostedState).not.toBe('ready');
    const sent = formRead([formRow({ formId: 'f1', deskPaidCents: 2500 })]);
    answer(sent);
    await waitFor(() => expect(result.current.hostedState).toBe('ready'));
    expect(result.current.formMoney?.data).toEqual(sent);
    expect(result.current.deskPaymentsOnDevice).toBe(NONE);
  });

  it('does not read the device for other reports', () => {
    const { result } = run('catalog');
    expect(result.current.deskPaymentsOnDevice).toBeUndefined();
  });
});
