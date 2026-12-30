// @vitest-environment node
// MYK9-3746: the database decides a late payment on an expired offer. Anything but
// 'revived', a failed call included, must leave the charge for the refund queue.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { reviveExpiredWaitlistClaim } from './paidEntryHelpers';

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), alertAdmin: vi.fn() }));
vi.mock('./webhookContext.ts', () => ({ stripe: {}, supabase: { rpc: mocks.rpc } }));
vi.mock('../_shared/alertAdmin.ts', () => ({ alertAdmin: mocks.alertAdmin }));

describe('reviveExpiredWaitlistClaim', () => {
  beforeEach(() => vi.clearAllMocks());

  it('reports a revived entry without alerting', async () => {
    mocks.rpc.mockResolvedValue({ data: 'revived', error: null });

    await expect(reviveExpiredWaitlistClaim('entry-1', 'pi_1', 'cs_1')).resolves.toBe(true);
    expect(mocks.rpc).toHaveBeenCalledWith('revive_expired_waitlist_claim', {
      p_entry_id: 'entry-1',
      p_payment_intent_id: 'pi_1',
    });
    expect(mocks.alertAdmin).not.toHaveBeenCalled();
  });

  it.each([
    ['a refusal', { data: 'spot_filled', error: null }],
    ['a failed call', { data: null, error: { message: 'connection reset' } }],
    ['no answer', { data: null, error: null }],
  ])('leaves the entry unrevived and alerts on %s', async (_label, reply) => {
    mocks.rpc.mockResolvedValue(reply);

    await expect(reviveExpiredWaitlistClaim('entry-1', 'pi_1', 'cs_1')).resolves.toBe(false);
    expect(mocks.alertAdmin).toHaveBeenCalledTimes(1);
  });
});
