// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import {
  MAX_PAGES,
  ownMode,
  StripeModeError,
  createStripeReader,
  listAll,
  type Page,
  type RawIntent,
  type ReconcileStripeClient,
} from './stripeReader';

const intent = (id: string, extra: Partial<RawIntent> = {}): RawIntent => ({
  id,
  created: 1_764_300_000,
  livemode: false,
  status: 'succeeded',
  amount_received: 5000,
  metadata: { type: 'entry' },
  ...extra,
});

function emptyPage<T>(): Promise<Page<T>> {
  return Promise.resolve({ data: [], has_more: false });
}

function client(overrides: Partial<ReconcileStripeClient> = {}): ReconcileStripeClient {
  return {
    paymentIntents: { list: () => emptyPage(), retrieve: vi.fn() },
    refunds: { list: () => emptyPage(), retrieve: vi.fn() },
    transfers: { list: () => emptyPage(), retrieve: vi.fn() },
    disputes: { list: () => emptyPage() },
    ...overrides,
  };
}

describe('listAll', () => {
  it('reads every page, asking for the next one after the last id', async () => {
    const list = vi
      .fn()
      .mockResolvedValueOnce({ data: [intent('pi_1'), intent('pi_2')], has_more: true })
      .mockResolvedValueOnce({ data: [intent('pi_3')], has_more: false });
    const all = await listAll(list, 1000, false, ownMode);
    expect(all.map(i => i.id)).toEqual(['pi_1', 'pi_2', 'pi_3']);
    expect(list).toHaveBeenNthCalledWith(1, { created: { gte: 1000 }, limit: 100 });
    expect(list).toHaveBeenNthCalledWith(2, {
      created: { gte: 1000 },
      limit: 100,
      starting_after: 'pi_2',
    });
  });

  it('refuses an object from the other mode', async () => {
    const list = vi
      .fn()
      .mockResolvedValue({ data: [intent('pi_1', { livemode: true })], has_more: false });
    await expect(listAll(list, 0, false, ownMode)).rejects.toBeInstanceOf(StripeModeError);
  });

  it('stops with an error instead of paging forever', async () => {
    const list = vi.fn().mockResolvedValue({ data: [intent('pi_1')], has_more: true });
    await expect(listAll(list, 0, false, ownMode)).rejects.toThrow('more than');
    expect(list).toHaveBeenCalledTimes(MAX_PAGES);
  });
});

describe('createStripeReader', () => {
  it('marks entry charges by metadata.type, and subscription payments as not', async () => {
    const reader = createStripeReader(
      client({
        paymentIntents: {
          list: () =>
            Promise.resolve({
              data: [
                intent('pi_cart'),
                intent('pi_link', { metadata: { type: 'entry_payment_request' } }),
                intent('pi_sub', { metadata: {} }),
              ],
              has_more: false,
            }),
          retrieve: vi.fn(),
        },
      }),
      false
    );
    const charges = await reader.listCharges(0);
    expect(charges.map(c => [c.id, c.entryCharge])).toEqual([
      ['pi_cart', true],
      ['pi_link', true],
      ['pi_sub', false],
    ]);
  });

  it('lists refunds with their payment intent expanded, so a subscription refund is known', async () => {
    const list = vi.fn().mockResolvedValue({
      data: [
        {
          // Stripe's Refund carries no livemode (stripe@17.7.0 types/Refunds.d.ts).
          id: 're_1',
          created: 1_764_300_000,
          status: 'succeeded',
          amount: 2000,
          payment_intent: intent('pi_sub', { metadata: {} }),
        },
      ],
      has_more: false,
    });
    const reader = createStripeReader(client({ refunds: { list, retrieve: vi.fn() } }), false);
    const [refund] = await reader.listRefunds(0);
    expect(list).toHaveBeenCalledWith(expect.objectContaining({ expand: ['data.payment_intent'] }));
    expect(refund).toMatchObject({ id: 're_1', paymentIntentId: 'pi_sub', entryCharge: false });
  });

  it('checks a refund by id, which has no livemode, by its expanded payment intent', async () => {
    const refund = (piLive: boolean) => ({
      id: 're_2',
      created: 1_764_300_000,
      status: 'pending',
      amount: 1500,
      payment_intent: intent('pi_1', { livemode: piLive }),
    });
    const retrieve = vi.fn(async () => refund(false));
    const reader = createStripeReader(
      client({ refunds: { list: () => emptyPage(), retrieve } }),
      false
    );
    await expect(reader.refunds(['re_2'])).resolves.toMatchObject({
      found: [{ id: 're_2', paymentIntentId: 'pi_1', entryCharge: true, status: 'pending' }],
      missing: [],
    });
    expect(retrieve).toHaveBeenCalledWith('re_2', { expand: ['payment_intent'] });

    const wrongMode = createStripeReader(
      client({ refunds: { list: () => emptyPage(), retrieve: vi.fn(async () => refund(true)) } }),
      false
    );
    await expect(wrongMode.refunds(['re_2'])).rejects.toBeInstanceOf(StripeModeError);
  });

  it('reports an id Stripe does not have as missing, and rethrows any other failure', async () => {
    const retrieve = vi.fn(async (id: string) => {
      if (id === 'pi_gone') throw Object.assign(new Error('No such'), { code: 'resource_missing' });
      if (id === 'pi_down') throw new Error('Stripe is down');
      return intent(id);
    });
    const reader = createStripeReader(
      client({ paymentIntents: { list: () => emptyPage(), retrieve } }),
      false
    );
    await expect(reader.charges(['pi_ok', 'pi_gone'])).resolves.toMatchObject({
      found: [{ id: 'pi_ok' }],
      missing: ['pi_gone'],
    });
    await expect(reader.charges(['pi_down'])).rejects.toThrow('Stripe is down');
  });
});
