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
  linkCustomerRowId,
  paymentLinkReceiptDeps,
  sendPaymentLinkReceipt,
  type ClaimantRowReads,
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
    const read = body.indexOf('const linkCustomerId = await readLinkCustomerRowId(freshSession);');
    expect(read).toBeGreaterThan(-1);
    expect(read).toBeLessThan(body.indexOf('for (const patch of result.patches)'));
    expect(body).toContain('customerId: linkCustomerId,');
    // The receipt comes LAST: after the order, and after every post-order alert, because a
    // failed receipt read or send throws (5xx) and a redelivery replays only the receipt and the
    // refund alert, never these alerts.
    const receipt = body.lastIndexOf(
      'await sendPaymentLinkReceipt(paymentLinkReceiptGate(session), session.id);'
    );
    expect(receipt).toBeGreaterThan(
      body.indexOf('await settlePaymentLinkObligation(refundQueueDeps, {')
    );
    for (const alert of [
      'payment-link-already-paid-',
      'payment-link-unknown-noop-',
      'payment-link-unresolved-root-',
      'payment-link-refund-manual-amount-',
      'payment-link-refund-cannot-refund-',
    ]) {
      expect(body.indexOf(alert), alert).toBeGreaterThan(-1);
      expect(receipt, `receipt after ${alert}`).toBeGreaterThan(body.indexOf(alert));
    }
    expect(body.replace(/\s+/g, ' ')).toContain(
      "if (link.status === 'paid') await sendPaymentLinkReceipt(paymentLinkReceiptGate(session), session.id);"
    );
    // A redelivery that finds the order already recorded retries it too.
    const route = source.slice(source.indexOf('alreadyFulfilled: async type => {'));
    expect(route.slice(0, route.indexOf('fulfillCart:'))).toContain(
      'await sendPaymentLinkReceipt(paymentLinkReceiptGate(session), session.id);'
    );
    // Every payment-link receipt goes through the wrapper that turns send_failed into a retry.
    expect(source).not.toContain('sendCartReceiptOnce(paymentLinkReceiptGate(');
  });
});

describe('linkCustomerRowId (MYK9-2681)', () => {
  const rowReads = (overrides: Partial<ClaimantRowReads> = {}): ClaimantRowReads => ({
    byStripeCustomer: vi.fn(async () => 'sc-claimant'),
    byRowId: vi.fn(async (id: string) => id),
    ...overrides,
  });

  it("looks up the session's Stripe customer id (the claimant's own link)", async () => {
    const r = rowReads();
    await expect(linkCustomerRowId({ customer: 'cus_claimant', metadata: null }, r)).resolves.toBe(
      'sc-claimant'
    );
    expect(r.byStripeCustomer).toHaveBeenCalledWith('cus_claimant');
    await linkCustomerRowId({ customer: { id: 'cus_expanded' }, metadata: null }, r);
    expect(r.byStripeCustomer).toHaveBeenLastCalledWith('cus_expanded');
    expect(r.byRowId).not.toHaveBeenCalled();
  });

  it("files a secretary's guest-Checkout link under the claimant row in its metadata", async () => {
    const r = rowReads();
    await expect(
      linkCustomerRowId(
        { customer: null, metadata: { claimant_customer_row_id: 'sc-claimant' } },
        r
      )
    ).resolves.toBe('sc-claimant');
    expect(r.byRowId).toHaveBeenCalledWith('sc-claimant');
    expect(r.byStripeCustomer).not.toHaveBeenCalled();
  });

  it('falls back to the metadata row when the session customer has no row', async () => {
    const r = rowReads({ byStripeCustomer: vi.fn(async () => null) });
    await expect(
      linkCustomerRowId(
        { customer: 'cus_guest', metadata: { claimant_customer_row_id: 'sc-claimant' } },
        r
      )
    ).resolves.toBe('sc-claimant');
  });

  it('a metadata row that no longer exists is null, never a dangling foreign key', async () => {
    const r = rowReads({ byRowId: vi.fn(async () => null) });
    await expect(
      linkCustomerRowId({ customer: null, metadata: { claimant_customer_row_id: 'sc-gone' } }, r)
    ).resolves.toBeNull();
  });

  it('a mail-in session names no customer, so its order keeps customer_id NULL', async () => {
    const r = rowReads();
    const customerId = await linkCustomerRowId({ customer: null, metadata: {} }, r);
    expect(r.byStripeCustomer).not.toHaveBeenCalled();
    expect(r.byRowId).not.toHaveBeenCalled();
    expect(
      buildPaymentLinkOrder({
        sessionId: 'cs_mail_in',
        paymentIntentId: 'pi_mail_in',
        amountTotalCents: 3210,
        currency: 'usd',
        linkId: 'link-2',
        customerId,
        showId: 'show-1',
        paidEntryIds: ['entry-mail-in'],
        entrySubtotalCents: 3000,
        platformFeeCents: 210,
        platformFeeRate: 7,
        stripeProcessingFeeCents: null,
        paidAt: '2026-12-01T00:00:00.000Z',
      }).customer_id
    ).toBeNull();
  });

  it('a failed lookup throws, so Stripe redelivers before anything is written', async () => {
    const down = async () => {
      throw new Error('db down');
    };
    await expect(
      linkCustomerRowId({ customer: 'cus_x', metadata: null }, rowReads({ byStripeCustomer: down }))
    ).rejects.toThrow('db down');
    await expect(
      linkCustomerRowId(
        { customer: null, metadata: { claimant_customer_row_id: 'sc-x' } },
        rowReads({ byRowId: down })
      )
    ).rejects.toThrow('db down');
  });

  it('the webhook reads the claimant from the fresh session, customer and metadata both', () => {
    const source = readFileSync(join(__dirname, 'index.ts'), 'utf8');
    expect(source).toContain('const linkCustomerId = await readLinkCustomerRowId(freshSession);');
    expect(source).toContain(
      '{ customer: session.customer ?? null, metadata: session.metadata ?? null }'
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

  // A promoted entry cannot carry the stamp before payment: trg_entries_receipt_email_server_only
  // forces it NULL on INSERT, no promotion or offer path writes it, and send-registration-email
  // stamps only its own submission's entries. A stamp present here therefore means this
  // claim's receipt went out (or another receipt covered the entry), and none is sent again.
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

  it('keeps an unverified subtotal unknown (null), never $0.00, and still states the charge', async () => {
    const send = vi.fn(async () => true);
    const r = reads({
      readOrder: vi.fn(async () => ({
        ...CLAIM_ORDER,
        entry_subtotal_cents: null,
        platform_fee_cents: null,
      })),
    });
    await sendCartReceiptOnce(paymentLinkReceiptDeps(r, send), 'cs_claim');
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ subtotalCents: null, totalCents: null, chargedCents: 3210 })
    );
  });
});

describe('sendPaymentLinkReceipt (MYK9-2681)', () => {
  it('throws on a send the provider did not accept, so the webhook answers 5xx and Stripe retries', async () => {
    const send = vi.fn(async () => false);
    await expect(
      sendPaymentLinkReceipt(paymentLinkReceiptDeps(reads(), send), 'cs_claim')
    ).rejects.toThrow(/could not be sent/);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('the retry sends again only while the entries carry no receipt stamp', async () => {
    const send = vi.fn(async () => true);
    const r = reads({ readEntryReceiptStamps: vi.fn(async () => ['2026-12-01T00:01:00Z']) });
    await expect(sendPaymentLinkReceipt(paymentLinkReceiptDeps(r, send), 'cs_claim')).resolves.toBe(
      'already_sent'
    );
    expect(send).not.toHaveBeenCalled();
  });

  it('returns every other outcome as is', async () => {
    const send = vi.fn(async () => true);
    await expect(
      sendPaymentLinkReceipt(paymentLinkReceiptDeps(reads(), send), 'cs_claim')
    ).resolves.toBe('sent');
    const mailIn = reads({
      readOrder: vi.fn(async () => ({ ...CLAIM_ORDER, customer_id: null })),
    });
    await expect(
      sendPaymentLinkReceipt(paymentLinkReceiptDeps(mailIn, send), 'cs_mail_in')
    ).resolves.toBe('no_recipient');
  });
});

describe('unverified entry prices on the claim receipt (MYK9-2681)', () => {
  it('only the payment-link receipt omits unrecorded entry fees; the cart keeps its prices', () => {
    const source = readFileSync(join(__dirname, 'index.ts'), 'utf8');
    expect(source).toContain('order => sendOrderReceipt(session, order, true)');
    expect(source).toContain('send: order => sendOrderReceipt(session, order),');
    expect(source).toContain(
      'entryFee: receiptEntryFeeCents(e.entry_fee, authoritative.omitUnverifiedEntryFees === true)'
    );
  });
});
