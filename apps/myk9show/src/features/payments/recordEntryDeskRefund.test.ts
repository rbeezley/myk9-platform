import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase', () => ({ supabase: { rpc } }));

import {
  DESK_REFUND_NOT_AUTHORIZED_MESSAGE,
  DESK_REFUND_NOT_AVAILABLE_MESSAGE,
  deskRefundErrorMessage,
  recordEntryDeskRefund,
} from './recordEntryDeskRefund';

const ANSWER = { id: 'form-1', payment_status: 'partial_refund', entries: [] };

describe('recordEntryDeskRefund (MYK9-2806)', () => {
  beforeEach(() => {
    rpc.mockReset().mockResolvedValue({ data: ANSWER, error: null });
  });

  it('calls the one-class desk refund with the class fee, and never a Stripe function', async () => {
    await expect(
      recordEntryDeskRefund({ entryId: 'e1', amount: 30, method: 'cash', note: '  ' })
    ).resolves.toBe(ANSWER);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('record_entry_desk_refund', {
      p_entry_id: 'e1',
      p_amount: 30,
      p_method: 'cash',
    });
  });

  it('throws the server refusal', async () => {
    rpc.mockResolvedValue({ error: { code: '22023', hint: 'card_paid' } });
    await expect(
      recordEntryDeskRefund({ entryId: 'e1', amount: 30, method: 'check', note: '' })
    ).rejects.toMatchObject({ hint: 'card_paid' });
  });

  it('words each refusal for the secretary', () => {
    expect(deskRefundErrorMessage({ hint: 'no_entry_form' })).toMatch(/not on an entry form/);
    expect(deskRefundErrorMessage({ hint: 'card_paid' })).toMatch(/paid by card/);
    expect(deskRefundErrorMessage({ hint: 'moved_up' })).toMatch(/moved up/);
    // MYK9-2806 (Codex 4877 r3): only check or cash money the form's ledger holds can fund it.
    expect(deskRefundErrorMessage({ hint: 'no_desk_money' })).toBe(
      'Refund not recorded. This entry form has no check or cash money left to refund this class from. Use the entry form to record it.'
    );
    expect(deskRefundErrorMessage({ hint: 'not_desk_paid' })).toBe(
      'Refund not recorded. This class was not paid by check or cash at the desk. Use the entry form to record it.'
    );
    expect(deskRefundErrorMessage({ code: '42501' })).toBe(DESK_REFUND_NOT_AUTHORIZED_MESSAGE);
    // The app is newer than the server: restarting cannot help, and nothing was recorded.
    expect(deskRefundErrorMessage({ code: 'PGRST202' })).toBe(DESK_REFUND_NOT_AVAILABLE_MESSAGE);
    expect(deskRefundErrorMessage(new Error('x'))).toBe(
      "We couldn't record that refund. Try again."
    );
  });
});
