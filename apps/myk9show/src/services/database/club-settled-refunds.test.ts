import { beforeEach, describe, expect, it, vi } from 'vitest';

const { rpc, from } = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock('./supabaseClient', () => ({ supabase: { rpc, from } }));

import { getShowPayoutStatus, recordClubSettledRefund } from './club-settled-refunds';

const INPUT = {
  entryId: 'entry-1',
  amount: 12.5,
  paidOn: '2026-12-30',
  method: 'check' as const,
  reference: '1042',
  note: '',
  clientRefundId: 'key-1',
};

beforeEach(() => {
  rpc.mockReset();
  from.mockReset();
});

describe('recordClubSettledRefund', () => {
  it('sends the amount, date, reference and retry key to the RPC', async () => {
    rpc.mockResolvedValue({ data: { id: 'refund-1' }, error: null });
    await recordClubSettledRefund(INPUT);
    expect(rpc).toHaveBeenCalledWith('record_club_settled_refund', {
      p_entry_id: 'entry-1',
      p_amount: 12.5,
      p_paid_on: '2026-12-30',
      p_method: 'check',
      p_reference: '1042',
      p_note: '',
      p_client_refund_id: 'key-1',
    });
  });

  it('carries the refusal code of a P0001 error', async () => {
    rpc.mockResolvedValue({
      data: null,
      error: { code: 'P0001', message: 'refunded_outside_app' },
    });
    await expect(recordClubSettledRefund(INPUT)).rejects.toMatchObject({
      code: 'refunded_outside_app',
    });
  });

  it('gives any other failure, and an empty answer, no code', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { code: '57014', message: 'timeout' } });
    await expect(recordClubSettledRefund(INPUT)).rejects.toMatchObject({ code: undefined });
    rpc.mockResolvedValueOnce({ data: null, error: null });
    await expect(recordClubSettledRefund(INPUT)).rejects.toMatchObject({ code: undefined });
  });
});

describe('getShowPayoutStatus', () => {
  it('ignores failed payouts and reads none as null', async () => {
    const maybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
    const neq = vi.fn(() => ({ maybeSingle }));
    const eq = vi.fn(() => ({ neq }));
    from.mockReturnValue({ select: () => ({ eq }) });
    await expect(getShowPayoutStatus('show-1')).resolves.toBeNull();
    expect(eq).toHaveBeenCalledWith('show_id', 'show-1');
    expect(neq).toHaveBeenCalledWith('status', 'failed');
  });
});
