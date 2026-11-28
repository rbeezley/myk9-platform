export const SUPPORT_PAYMENT_REFUND_PATTERN_SOURCE = String.raw`\b(payment|payments|paid|paying|charge|charged|charges|refund|refunded|refunds|stripe|checkout|credit card|debit card|card declined|invoice|invoices|billing|payout|payouts|withdrawal|withdrawals|transaction|transactions|receipt|receipts)\b`;

const PAYMENT_REFUND_PATTERN = new RegExp(SUPPORT_PAYMENT_REFUND_PATTERN_SOURCE, 'i');

export function isPaymentOrRefundQuestion(message: string): boolean {
  return PAYMENT_REFUND_PATTERN.test(message);
}

// MYK9-2505 (owner decision 2026-11-28, "Guides answer"): every money question goes to the
// guide path, whose prompt forbids answering from account data and hands off a question about
// one person's own charge, payout or refund. Only these unmistakable disputes skip the model and
// go straight to a person. A dispute worded another way gets a guide quote and the offer of a
// person, never an answer about her account. Do not grow this into a classifier: a phrase list
// cannot tell a policy question from a dispute (Codex rounds 1-2 on #4539).
// A direct request for a refund: "Please refund my entry", "Can you refund me?".
const REFUND_REQUESTS: RegExp[] = [
  /\bplease\s+refund\b/i,
  /\b(?:can|could|would|will)\s+you\s+(?:please\s+)?refund\b/i,
  /\bi(?:\s+want|\s+need|\s+would\s+like|['\u2019]d\s+like)\s+(?:a|my)\s+refund\b/i,
];

// A report that it already happened to her: "Stripe charged me twice", "my card was declined".
const DISPUTE_REPORTS: RegExp[] = [
  /\brefund\s+me\b/i,
  /\b(?:charged|billed)\s+(?:me\s+|us\s+)?(?:twice|double|two\s+times)\b/i,
  /\bcharge[ds]?\s+(?:me|us)\s+(?:twice|double|two\s+times)\b/i,
  /\b(?:i|we)\s+paid\s+(?:twice|double|two\s+times)\b/i,
  /\b(?:i|we)(?:\s+was|\s+were|\s+got|\s+have\s+been|['\u2019]ve\s+been)\s+(?:double[-\s]?)(?:charged|billed)\b/i,
  /\b(?:card|payment)\s+(?:was\s+|got\s+|has\s+been\s+|keeps\s+getting\s+)?declined\b/i,
  /\b(?:i|we)\s+(?:still\s+)?(?:have\s+not|haven't|never|did\s+not|didn't)\s+(?:yet\s+)?(?:received|got|gotten)\s+(?:my|our|the|a)\s+(?:refund|payout|payment|money|deposit)s?\b/i,
];

// "Will I be charged twice?", "What happens if a payment is declined?": a question about the
// policy, which the guides answer.
const HYPOTHETICAL = /\b(?:will|would|could|might|if|what\s+happens|in\s+case|avoid|prevent)\b/i;

/** An unmistakable request or dispute about her own money: it goes straight to a person. */
export function needsPaymentEscalation(message: string): boolean {
  if (REFUND_REQUESTS.some(pattern => pattern.test(message))) return true;
  if (HYPOTHETICAL.test(message)) return false;
  return DISPUTE_REPORTS.some(pattern => pattern.test(message));
}
