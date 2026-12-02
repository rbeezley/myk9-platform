// @vitest-environment node
// MYK9-2681: a claimed waitlist place is paid through a payment link. Its order
// must name the claimant's stripe_customers row (the enrollment sync files the
// order and its entry under the claimant's entry form from it), and the claimant
// gets the same receipt as a cart checkout, with that form's confirmation number.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { settlePaymentLinkObligation, type RefundQueueDeps } from '../_shared/refundRequests';
import { sendCartReceiptOnce } from './cartConfirmationReplay';
import { buildPaymentLinkOrder } from './paymentLinkOrder';
import {
  paymentLinkReceiptDeps,
  type PaymentLinkOrderRow,
  type PaymentLinkReceiptReads,
} from './paymentLinkReceipt';

const CLAIM_ORDER: PaymentLinkOrderRow = {
  entry_ids: ['entry-claim'],
  show_id: 'show-1',
  customer_id: 'sc-claimant',
  enrollment_id: 'enr-378',
  amount_cents: 3210,
  entry_subtotal_cents: 3000,
  platform_fee_cents: 210,
};

function reads(overrides: Partial<PaymentLinkReceiptReads> = {}): PaymentLinkReceiptReads {
  return {
    readLinkStatus: vi.fn(async () => 'paid'),
    readOrder: vi.fn(async () => CLAIM_ORDER),
    readCustomerPersonId: vi.fn(async () => 'person-exhibitor6'),
    readEntryReceiptStamps: vi.fn(async () => [null]),
    readConfirmationNumber: vi.fn(async (id: string | null) => (id ? 'MK9-000378' : null)),
    ...overrides,
  };
}

describe('claim payment order (MYK9-2681)', () => {
  it("hands queue_payment_link_refund an order naming the claimant's customer row", async () => {
    const rpc = vi.fn<RefundQueueDeps['rpc']>(async () => ({
      data: [
        {
          link_status: 'paid',
          link_closed: true,
          order_created: true,
          refund_request_id: null,
          created: false,
          request_status: null,
          amount_cents: null,
        },
      ],
      error: null,
    }));
    await settlePaymentLinkObligation(
      { rpc, alertAdmin: vi.fn(async () => {}) },
      {
        sessionId: 'cs_claim',
        paymentIntentId: 'pi_claim',
        linkId: 'link-1',
        closeLinkFrom: 'open',
        owed: null,
        showId: 'show-1',
        order: buildPaymentLinkOrder({
          sessionId: 'cs_claim',
          paymentIntentId: 'pi_claim',
          amountTotalCents: 3210,
          currency: 'usd',
          linkId: 'link-1',
          customerId: 'sc-claimant',
          showId: 'show-1',
          paidEntryIds: ['entry-claim'],
          entrySubtotalCents: 3000,
          platformFeeCents: 210,
          platformFeeRate: 7,
          stripeProcessingFeeCents: 123,
          paidAt: '2026-12-01T00:00:00.000Z',
        }),
        paidEntryIds: ['entry-claim'],
      }
    );
    expect(rpc).toHaveBeenCalledWith(
      'queue_payment_link_refund',
      expect.objectContaining({
        p_order: expect.objectContaining({
          customer_id: 'sc-claimant',
          show_id: 'show-1',
          entry_ids: ['entry-claim'],
          status: 'succeeded',
        }),
        p_paid_entry_ids: ['entry-claim'],
      })
    );
  });

  it('the webhook reads the session customer before any write and puts it on the order', () => {
    const source = readFileSync(join(__dirname, 'index.ts'), 'utf8');
    const start = source.indexOf('async function handleEntryPaymentRequestCompleted(');
    const body = source.slice(start, source.indexOf('\nasync function ', start + 1));
    const read = body.indexOf(
      'const linkCustomerId = await readLinkCustomerRowId(freshSession.customer ?? null);'
    );
    expect(read).toBeGreaterThan(-1);
    expect(read).toBeLessThan(body.indexOf('for (const patch of result.patches)'));
    expect(body).toContain('customerId: linkCustomerId,');
    // The receipt follows the order, and a redelivery of a closed link retries it.
    expect(
      body.indexOf('await sendCartReceiptOnce(paymentLinkReceiptGate(session), session.id);')
    ).toBeGreaterThan(body.indexOf('await settlePaymentLinkObligation(refundQueueDeps, {'));
    expect(body.replace(/\s+/g, ' ')).toContain(
      "if (link.status === 'paid') await sendCartReceiptOnce(paymentLinkReceiptGate(session), session.id);"
    );
    // A redelivery that finds the order already recorded retries it too.
    const route = source.slice(source.indexOf('alreadyFulfilled: async type => {'));
    expect(route.slice(0, route.indexOf('fulfillCart:'))).toContain(
      'await sendCartReceiptOnce(paymentLinkReceiptGate(session), session.id);'
    );
  });
});

describe('claim payment receipt (MYK9-2681)', () => {
  it("sends the cart receipt to the claimant with their form's confirmation number", async () => {
    const send = vi.fn(async () => true);
    const r = reads();
    await expect(sendCartReceiptOnce(paymentLinkReceiptDeps(r, send), 'cs_claim')).resolves.toBe(
      'sent'
    );
    expect(r.readCustomerPersonId).toHaveBeenCalledWith('sc-claimant');
    expect(r.readConfirmationNumber).toHaveBeenCalledWith('enr-378');
    expect(send).toHaveBeenCalledWith({
      entryIds: ['entry-claim'],
      showId: 'show-1',
      exhibitorPersonId: 'person-exhibitor6',
      subtotalCents: 3000,
      totalCents: 3210,
      chargedCents: 3210,
      confirmationNumber: 'MK9-000378',
    });
  });

  it('sends nothing for a mail-in payment request, whose payer is not known', async () => {
    const send = vi.fn(async () => true);
    const r = reads({ readOrder: vi.fn(async () => ({ ...CLAIM_ORDER, customer_id: null })) });
    await expect(sendCartReceiptOnce(paymentLinkReceiptDeps(r, send), 'cs_mail_in')).resolves.toBe(
      'no_recipient'
    );
    expect(send).not.toHaveBeenCalled();
  });

  it('sends nothing twice: entries already stamped with a receipt', async () => {
    const send = vi.fn(async () => true);
    const r = reads({ readEntryReceiptStamps: vi.fn(async () => ['2026-12-01T00:01:00Z']) });
    await expect(sendCartReceiptOnce(paymentLinkReceiptDeps(r, send), 'cs_claim')).resolves.toBe(
      'already_sent'
    );
    expect(send).not.toHaveBeenCalled();
  });

  it('sends nothing while the link is still open (not yet recorded)', async () => {
    const send = vi.fn(async () => true);
    const r = reads({ readLinkStatus: vi.fn(async () => 'open') });
    await expect(sendCartReceiptOnce(paymentLinkReceiptDeps(r, send), 'cs_claim')).resolves.toBe(
      'not_latched'
    );
    expect(send).not.toHaveBeenCalled();
  });

  it('leaves the total unstated when the order has no fee snapshot', async () => {
    const send = vi.fn(async () => true);
    const r = reads({
      readOrder: vi.fn(async () => ({ ...CLAIM_ORDER, platform_fee_cents: null })),
    });
    await sendCartReceiptOnce(paymentLinkReceiptDeps(r, send), 'cs_claim');
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ totalCents: null }));
  });
});
