import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ReactNode } from 'react';

const single = vi.fn();
const eq = vi.fn((_column: string, _id: string) => ({ single }));
vi.mock('@/lib/supabase', () => ({
  supabase: { from: () => ({ select: () => ({ eq }) }) },
}));

import { useWithdrawalRefundSuggestion } from './useWithdrawalRefundSuggestion';

function createWrapper() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
}

const snapshot = {
  cutoffDate: '2026-06-01',
  retentionType: 'flat',
  retentionValue: 1000,
  notes: null,
};

describe('useWithdrawalRefundSuggestion', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    single.mockReset();
  });

  it('drives the cutoff off withdrawn_at, NOT now: withdrawn before cutoff → full refund', async () => {
    // withdrawn_at is May 15 (before the June 1 cutoff). If the hook regressed to
    // using `now()` (well past the cutoff) this would flip to after_cutoff — so
    // this case pins the P1b fix.
    single.mockResolvedValue({
      data: {
        withdrawal_policy_snapshot: snapshot,
        withdrawn_at: '2026-05-15T12:00:00Z',
        trials: { timezone: 'America/New_York' },
      },
      error: null,
    });
    const { result } = renderHook(() => useWithdrawalRefundSuggestion('e1', 3000), {
      wrapper: createWrapper(),
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toMatchObject({
      hasPolicy: true,
      reason: 'before_cutoff',
      refundCents: 3000,
      retainedCents: 0,
    });
  });

  it('withdrawn after the cutoff → retains the fee', async () => {
    single.mockResolvedValue({
      data: {
        withdrawal_policy_snapshot: snapshot,
        withdrawn_at: '2026-06-15T12:00:00Z',
        trials: { timezone: 'America/New_York' },
      },
      error: null,
    });
    const { result } = renderHook(() => useWithdrawalRefundSuggestion('e1', 3000), {
      wrapper: createWrapper(),
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toMatchObject({
      reason: 'after_cutoff',
      refundCents: 2000,
      retainedCents: 1000,
    });
  });

  it('no snapshot → hasPolicy false, suggests full + requiresManual', async () => {
    single.mockResolvedValue({
      data: { withdrawal_policy_snapshot: null, withdrawn_at: null, trials: null },
      error: null,
    });
    const { result } = renderHook(() => useWithdrawalRefundSuggestion('e1', 3000), {
      wrapper: createWrapper(),
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toMatchObject({
      hasPolicy: false,
      refundCents: 3000,
      requiresManual: true,
      reason: 'no_policy',
    });
  });

  // MYK9-2441: a moved-up dog's snapshot sits on the money root, but its
  // withdrawal is stamped on the destination row the secretary opened.
  describe('moved-up dog', () => {
    const rootRow = {
      withdrawal_policy_snapshot: snapshot,
      withdrawn_at: null,
      trials: { timezone: 'America/New_York' },
    };

    it('judges the cutoff from the withdrawn destination, not the root', async () => {
      single
        .mockResolvedValueOnce({ data: rootRow, error: null })
        .mockResolvedValueOnce({ data: { withdrawn_at: '2026-06-15T12:00:00Z' }, error: null });
      const { result } = renderHook(
        () => useWithdrawalRefundSuggestion('root', 3000, true, 'destination'),
        { wrapper: createWrapper() }
      );
      await waitFor(() => expect(result.current.isSuccess).toBe(true));
      expect(eq.mock.calls.map(call => call[1])).toEqual(['root', 'destination']);
      expect(result.current.data).toMatchObject({
        reason: 'after_cutoff',
        refundCents: 2000,
        retainedCents: 1000,
        requiresManual: false,
      });
    });

    it('works the same after a multi-step move: only the opened row is read', async () => {
      single
        .mockResolvedValueOnce({ data: rootRow, error: null })
        .mockResolvedValueOnce({ data: { withdrawn_at: '2026-05-15T12:00:00Z' }, error: null });
      const { result } = renderHook(
        () => useWithdrawalRefundSuggestion('root', 3000, true, 'second-move'),
        { wrapper: createWrapper() }
      );
      await waitFor(() => expect(result.current.isSuccess).toBe(true));
      expect(eq.mock.calls.map(call => call[1])).toEqual(['root', 'second-move']);
      expect(result.current.data).toMatchObject({ reason: 'before_cutoff', refundCents: 3000 });
    });

    it('stays in manual review while the destination is not withdrawn', async () => {
      single
        .mockResolvedValueOnce({ data: rootRow, error: null })
        .mockResolvedValueOnce({ data: { withdrawn_at: null }, error: null });
      const { result } = renderHook(
        () => useWithdrawalRefundSuggestion('root', 3000, true, 'destination'),
        { wrapper: createWrapper() }
      );
      await waitFor(() => expect(result.current.isSuccess).toBe(true));
      expect(result.current.data).toMatchObject({ requiresManual: true, reason: 'manual_review' });
    });

    it('reads the root only when the opened row is the root', async () => {
      single.mockResolvedValueOnce({
        data: { ...rootRow, withdrawn_at: '2026-05-15T12:00:00Z' },
        error: null,
      });
      const { result } = renderHook(() => useWithdrawalRefundSuggestion('e1', 3000, true, 'e1'), {
        wrapper: createWrapper(),
      });
      await waitFor(() => expect(result.current.isSuccess).toBe(true));
      expect(eq).toHaveBeenCalledTimes(1);
      expect(result.current.data).toMatchObject({ reason: 'before_cutoff' });
    });
  });
});
