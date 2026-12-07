import { beforeEach, describe, expect, it, vi } from 'vitest';

// MYK9-2828: the report's read carries which classes a desk refund named, from the ledger.

const rpc = vi.fn();
const listClassRefundEntryIds = vi.fn();

vi.mock('@/lib/supabase', () => ({
  supabase: { rpc: (...args: unknown[]) => rpc(...args) },
}));
vi.mock('@/services/database/show-payments', () => ({
  listClassRefundEntryIds: (...args: unknown[]) => listClassRefundEntryIds(...args),
}));

const { fetchFinancialReportForms } = await import('./financialReportForms');

const PAYLOAD = {
  forms: [],
  unmatched_refund_cents: 0,
  service_fee_refunded_cents: 0,
  formless_entry_ids: [],
};

describe('fetchFinancialReportForms class refunds (MYK9-2828)', () => {
  beforeEach(() => {
    rpc.mockReset();
    listClassRefundEntryIds.mockReset();
  });

  it("returns the ledger's class-refund entries with the money", async () => {
    rpc.mockResolvedValue({ data: PAYLOAD, error: null });
    listClassRefundEntryIds.mockResolvedValue(new Set(['entry-7']));
    const read = await fetchFinancialReportForms('show-1');
    expect(listClassRefundEntryIds).toHaveBeenCalledWith('show-1');
    expect(read.classRefundEntryIds).toEqual(['entry-7']);
  });

  it('fails whole when the class-refund read fails, rather than print a refund unnamed', async () => {
    rpc.mockResolvedValue({ data: PAYLOAD, error: null });
    listClassRefundEntryIds.mockRejectedValue(new Error('offline'));
    await expect(fetchFinancialReportForms('show-1')).rejects.toThrow('offline');
  });
});
