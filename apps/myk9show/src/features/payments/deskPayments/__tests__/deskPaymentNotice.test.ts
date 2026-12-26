import { beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
import type { SyncFailedEventDetail } from '@/providers/replicationSyncFormatters';
import { DESK_PAYMENT_STOPPED_NOTICE, withoutDeskPayments } from '../deskPaymentNotice';

vi.mock('sonner', () => ({ toast: { warning: vi.fn() } }));

const payment = {
  id: 'p1',
  tableName: 'show_payments',
  rowId: 'pay-1',
  rpc: { name: 'record_enrollment_payment' },
};
const score = { id: 's1', tableName: 'entries', rowId: 'entry-1' };

function detail(mutations: unknown[]): SyncFailedEventDetail {
  return { count: mutations.length, mutations } as unknown as SyncFailedEventDetail;
}

describe('withoutDeskPayments (MYK9-2479)', () => {
  beforeEach(() => {
    vi.mocked(toast.warning).mockClear();
  });

  it('takes payments out of the general notice and warns once on their own', () => {
    const result = withoutDeskPayments(detail([payment, score]));
    expect(result.count).toBe(1);
    expect(result.mutations).toEqual([score]);
    expect(toast.warning).toHaveBeenCalledWith(DESK_PAYMENT_STOPPED_NOTICE, {
      id: 'desk-payment-stopped',
    });
  });

  it('leaves a notice with no payments untouched', () => {
    const input = detail([score]);
    expect(withoutDeskPayments(input)).toBe(input);
    expect(toast.warning).not.toHaveBeenCalled();
  });
});
