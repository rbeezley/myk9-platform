export const SUPPORT_PAYMENT_REFUND_PATTERN_SOURCE = String.raw`\b(payment|payments|paid|paying|charge|charged|charges|refund|refunded|refunds|stripe|checkout|credit card|debit card|card declined|invoice|billing|payout|withdrawal|transaction|receipt)\b`;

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
const ALWAYS_TO_A_PERSON: RegExp[] = [
  // charged or billed twice: "charged me twice", "Stripe charge me twice", "billed twice"
  /\b(?:charged?|billed?|bill|paid|pay)\s+(?:me\s+|us\s+)?(?:twice|double|two\s+times)\b/i,
  /\bdouble[-\s]?(?:charged|billed|charge|payment)\b/i,
  /\bduplicate\s+(?:charges?|payments?)\b/i,
  // "refund me", "refund my entry", "refund our order"
  /\brefund\s+(?:me|my|us|our)\b/i,
  // "my card was declined", "payment declined"
  /\bdeclined\b/i,
  // "I have not received my refund", "never got the payout"
  /\b(?:haven't|have\s+not|hasn't|has\s+not|never|didn't|did\s+not|not)\s+(?:yet\s+)?(?:received|got|gotten)\s+(?:my\s+|our\s+|the\s+|a\s+)?(?:refunds?|payouts?|payments?|money|deposits?)\b/i,
];

/** An unmistakable dispute about one charge, refund or payout: it goes straight to a person. */
export function needsPaymentEscalation(message: string): boolean {
  return ALWAYS_TO_A_PERSON.some(pattern => pattern.test(message));
}
