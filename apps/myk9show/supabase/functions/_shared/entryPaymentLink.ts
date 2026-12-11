// Pure builder for a secretary-initiated entry payment-link Checkout Session.
// Deno-free (colocated vitest) — mirrors stripe-checkout's entry line-item +
// fee-on-top model so a link-paid entry charges identically to a self-pay cart.
//
// The whole charge lands in the PLATFORM account (hold-and-transfer model — the
// club is paid later by cron-process-payouts; the platform fee is a retained
// line item). So this session carries NO connected-account params by design.

import {
  calculatePlatformFeeCents,
  stampPlatformFeeRates,
  type PlatformFeeRates,
} from './platformFee.ts';
import { formatStatementDescriptorSuffix } from './statementDescriptor.ts';
import {
  MAX_ENTRIES_PER_PAYMENT_LINK,
  packEntryIdsMetadata,
  type EntryIdsMetadata,
} from './entryIdsMetadata.ts';

export interface PaymentLinkEntry {
  entryId: string;
  /** Authoritative fee in cents — recomputed server-side, never a client value. */
  authoritativeFeeCents: number;
  dogName: string;
  className: string;
  showName: string;
}

export interface BuildEntryPaymentLinkInput {
  entries: PaymentLinkEntry[];
  /** Percent + flat component + floor, exactly as stripe-checkout applies them. */
  platformFeeRates: PlatformFeeRates;
  successUrl: string;
  cancelUrl: string;
  /** Unix epoch seconds; Stripe's minimum is now + 30 min. */
  expiresAtEpoch: number;
  /** Withdrawal-policy disclosure shown to the PAYER on the Stripe page
   *  (custom_text.submit). Omitted → no custom_text. Stripe caps it at 1200 chars. */
  withdrawalPolicyText?: string;
  /** MYK9-2681: the claimant's Stripe customer (cus_...), only when the claimant asked for the
   *  link themselves. Stripe fills in their email, and the webhook files the order under it. */
  customerId?: string;
  /** MYK9-2681: the claimant's stripe_customers.id on a link someone else made (a guest
   *  Checkout). Server-only session metadata; the webhook files the order under it. */
  claimantCustomerRowId?: string;
}

interface LineItem {
  price_data: {
    currency: string;
    unit_amount: number;
    product_data: {
      name: string;
      description?: string;
      metadata?: Record<string, string>;
    };
  };
  quantity: number;
}

export interface EntryPaymentLinkSessionParams {
  mode: 'payment';
  line_items: LineItem[];
  expires_at: number;
  success_url: string;
  cancel_url: string;
  /** Entry ids per packEntryIdsMetadata: `entry_ids`, or `entry_ids_parts` + `entry_ids_N`. */
  metadata: EntryIdsMetadata & {
    type: 'entry_payment_request';
    platform_fee_percent: string;
    platform_fee_flat_cents: string;
    platform_fee_min_cents: string;
    /** Present only on a waitlist claim link someone other than the claimant made. */
    claimant_customer_row_id?: string;
  };
  payment_intent_data: {
    metadata: EntryIdsMetadata & { type: 'entry_payment_request' };
    statement_descriptor_suffix: string;
  };
  /** Present only when a disclosure string is supplied — Stripe shows it above
   *  the Pay button, so the payer sees the policy before paying. */
  custom_text?: { submit: { message: string } };
  /** Present only on the claimant's own waitlist claim link (customerId). */
  customer?: string;
}

/** Stripe caps custom_text.submit.message at 1200 chars. */
const CUSTOM_TEXT_MAX = 1200;

export function buildEntryPaymentLinkSession(
  input: BuildEntryPaymentLinkInput
): EntryPaymentLinkSessionParams {
  if (input.entries.length === 0) {
    // An empty session would create a $0 (or chargeless) link — never useful and
    // a sign the caller filtered everything out. Fail loud.
    throw new Error('buildEntryPaymentLinkSession: no entries to charge');
  }
  if (input.entries.length > MAX_ENTRIES_PER_PAYMENT_LINK) {
    // Stripe Checkout refuses more than 100 line items; the caller refuses with words first.
    throw new Error(
      `buildEntryPaymentLinkSession: ${input.entries.length} entries; one link takes ${MAX_ENTRIES_PER_PAYMENT_LINK}`
    );
  }

  const lineItems: LineItem[] = input.entries.map(e => ({
    price_data: {
      currency: 'usd',
      unit_amount: e.authoritativeFeeCents,
      product_data: {
        name: `${e.dogName} - ${e.className}`,
        description: e.showName,
        metadata: { type: 'entry', entry_id: e.entryId },
      },
    },
    quantity: 1,
  }));

  // Platform fee ON TOP (fee-on-top decision — the exhibitor pays it), summed
  // from the authoritative per-entry fees, mirroring stripe-checkout exactly.
  const subtotal = input.entries.reduce((sum, e) => sum + e.authoritativeFeeCents, 0);
  const platformFeeCents = calculatePlatformFeeCents(subtotal, input.platformFeeRates);
  if (platformFeeCents > 0) {
    lineItems.push({
      price_data: {
        currency: 'usd',
        unit_amount: platformFeeCents,
        product_data: {
          // MYK9-229: "processing fee" implied the WHOLE amount was payment
          // processing. It is not — part is Stripe's card processing and part
          // is myK9Show's. Deliberately still ONE line: Stripe's exact fee is
          // unknown until the payment settles, so splitting it here would bake
          // an ESTIMATE into a payment receipt as though it were exact. The
          // computed split belongs in the cart and on /fees, both labelled
          // approximate; the receipt states only what was actually charged.
          name: 'Service fee',
          description: 'Card processing and myK9Show',
          metadata: { type: 'platform_fee' },
        },
      },
      quantity: 1,
    });
  }

  // The entry ids, for anyone reading the payment in Stripe. The webhook reconciles from the
  // entry_payment_links row instead. MYK9-2939: split across values past Stripe's 500 characters.
  const entryIdsMetadata = packEntryIdsMetadata(input.entries.map(e => e.entryId));

  const disclosure = input.withdrawalPolicyText?.trim();
  // MYK9-1976: never cut a refund policy. The caller refuses an over-long one with words for
  // the secretary; reaching here with one is a bug, so fail loudly rather than send half.
  if (disclosure && disclosure.length > CUSTOM_TEXT_MAX) {
    throw new Error(
      `withdrawal policy disclosure is ${disclosure.length} characters; Stripe allows ${CUSTOM_TEXT_MAX}`
    );
  }

  return {
    mode: 'payment',
    line_items: lineItems,
    expires_at: input.expiresAtEpoch,
    success_url: input.successUrl,
    cancel_url: input.cancelUrl,
    metadata: {
      type: 'entry_payment_request',
      ...entryIdsMetadata,
      // Stamp the rates this link was computed with so the webhook validates
      // against the exact charged rates, not a live re-read that could drift.
      ...stampPlatformFeeRates(input.platformFeeRates),
      ...(input.claimantCustomerRowId
        ? { claimant_customer_row_id: input.claimantCustomerRowId }
        : {}),
    },
    payment_intent_data: {
      metadata: { type: 'entry_payment_request', ...entryIdsMetadata },
      statement_descriptor_suffix: formatStatementDescriptorSuffix(input.entries[0].showName),
    },
    ...(disclosure ? { custom_text: { submit: { message: disclosure } } } : {}),
    ...(input.customerId ? { customer: input.customerId } : {}),
  };
}
