export const SUPPORT_PAYMENT_REFUND_PATTERN_SOURCE = String.raw`\b(payment|payments|paid|paying|charge|charged|charges|refund|refunded|refunds|stripe|checkout|credit card|debit card|card declined|invoice|invoices|billing|payout|payouts|withdrawal|withdrawals|transaction|transactions|receipt|receipts)\b`;

const PAYMENT_REFUND_PATTERN = new RegExp(SUPPORT_PAYMENT_REFUND_PATTERN_SOURCE, 'i');

export function isPaymentOrRefundQuestion(message: string): boolean {
  return PAYMENT_REFUND_PATTERN.test(message);
}

// MYK9-2505 (owner decision 2026-11-28, option 1 twice): AskQ no longer sorts money questions
// by wording. Every one reaches the guides, whose prompt forbids answering from account data and
// hands off what the guides cannot answer (MYK9-2589 removed the one-person line). This keyword check stays
// for support triage (scripts/support-triage/carveOuts.ts), which only routes email to a person.
// Do not bring a phrase list back to AskQ: three Codex rounds showed it cannot tell a policy
// question from a dispute (#4539).
