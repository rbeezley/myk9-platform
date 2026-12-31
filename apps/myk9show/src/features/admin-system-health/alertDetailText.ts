/**
 * Shared rendering rules for operator-alert `detail` JSON (MYK9-2538 PR 2b).
 *
 * `describeAlertDetail` is the ONE place a detail object becomes words. The
 * admin dashboard's triage queue (summarizeAlertDetail) and the System health
 * alerts list (formatAlertDetail) both call it, so the two surfaces cannot
 * disagree about how an alert reads.
 *
 * Keys it knows by name become phrases; every other key is humanized by
 * `alertDetailGeneric` ("Refunded amount: $12.50"), never printed as a raw
 * field name. A key that is an identifier (payment intent, session, cart and
 * refund ids) is never printed. Prose the server wrote is shown as written,
 * ids inside it included. The raw field-by-field
 * text still exists, behind the "Technical details" button, as
 * `technicalDetailEntryText`.
 *
 * Keys the alert writers put in `detail` that have their own phrase:
 *   words:      kind, amount_cents, paid_amount_cents, reason (a known refund
 *               reason), summary, message, text, body, detail, error,
 *               configError, errors, html (fallback)
 *   counted:    missing_class_ids, invalid_entry_ids, waitlisted_cart_item_ids,
 *               denied_cart_item_ids, failed_cart_item_ids, crossed
 *   email:      email_action_type, email_type, failure_category, delivery_status,
 *               recipient_email
 *   job:        job_name
 */
import { humanizeRemainingDetail } from './alertDetailGeneric';
import { formatMoney, proseOf, cap, toPlainText } from './alertDetailPlain';
import { refundKindLabel } from './refundRequestsPresentation';
import { KNOWN_REFUND_REASONS, refundReasonText } from './refundRequestNames';

type Detail = Record<string, unknown>;

/** Keys whose value IS the message; prefixing them ("html: …") is noise. */
const MESSAGE_KEYS = /^(html|message|text|body|detail)$/i;

/** `password_reset` -> `password reset`. */
function words(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = value.replace(/[_-]+/g, ' ').trim().toLowerCase();
  return text || null;
}

function sentenceCase(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

function listLength(value: unknown): number {
  return Array.isArray(value) ? value.length : 0;
}

/** The payout mismatch sentence as written today (MYK9-3845), and as older alerts stored it. */
const MISMATCH_SENTENCES = [
  /^The money already went out: Stripe sent (\$[\d,]+\.\d{2}) \(transfer tr_\w+\s?\) for .+? \(show [\da-f-]{36}\s?\), but its entries now add up to (\$[\d,]+\.\d{2})\./i,
  /^Show [\da-f-]{36} was reconciled to existing transfer tr_\w+ for (\$[\d,]+\.\d{2}), but today's recompute from entries says (\$[\d,]+\.\d{2}) is owed\./i,
];

/**
 * Existing alerts store the payout writer's HTML, not structured amounts.
 * Recognize only its complete sentence; never infer amounts from arbitrary
 * diagnostics. The original stays available through the technical text.
 */
function htmlSentence(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = toPlainText(value);
  if (!text) return null;
  const mismatch = MISMATCH_SENTENCES.map(sentence => text.match(sentence)).find(Boolean);
  if (mismatch) {
    return `Existing payout: ${mismatch[1]}. Recalculated amount owed: ${mismatch[2]}. Review this payout before resolving.`;
  }
  const sentence = toPlainText(value);
  return sentence ? cap(sentence) : null;
}

function isKnownRefundKind(kind: unknown): kind is string {
  return typeof kind === 'string' && refundKindLabel(kind) !== refundKindLabel('');
}

function moneyParts(detail: Detail): string[] {
  const parts: string[] = [];
  const amount = detail.amount_cents;
  if (typeof amount === 'number' && Number.isFinite(amount)) {
    parts.push(`Amount: ${formatMoney(amount)}`);
  }
  const paid = detail.paid_amount_cents;
  if (typeof paid === 'number' && Number.isFinite(paid)) {
    parts.push(`Paid: ${formatMoney(paid)}`);
  }
  return parts;
}

function countedParts(detail: Detail): string[] {
  const parts: string[] = [];
  const missing = listLength(detail.missing_class_ids);
  if (missing > 0) parts.push(`${plural(missing, 'class is', 'classes are')} not in this show`);
  const invalid = listLength(detail.invalid_entry_ids);
  if (invalid > 0) parts.push(`${plural(invalid, 'entry', 'entries')} could not be honored`);
  const lines: Array<[string, string]> = [
    ['waitlisted_cart_item_ids', 'waitlisted'],
    ['denied_cart_item_ids', 'denied'],
    ['failed_cart_item_ids', 'failed'],
  ];
  for (const [key, outcome] of lines) {
    const n = listLength(detail[key]);
    if (n > 0) parts.push(`${plural(n, 'cart line', 'cart lines')} ${outcome}`);
  }
  const crossed = Array.isArray(detail.crossed)
    ? detail.crossed.map(words).filter((w): w is string => Boolean(w))
    : [];
  if (crossed.length > 0) parts.push(`Limits reached: ${crossed.join(', ')}`);
  return parts;
}

function emailParts(detail: Detail): string[] {
  const parts: string[] = [];
  const type = words(detail.email_action_type) ?? words(detail.email_type);
  if (type) parts.push(`${sentenceCase(type)} email`);
  const problem = words(detail.failure_category) ?? words(detail.delivery_status);
  if (problem) parts.push(`Problem: ${problem}`);
  const to = proseOf(detail.recipient_email);
  if (to) parts.push(`Sent to ${to}`);
  return parts;
}

function proseParts(detail: Detail): string[] {
  const parts: string[] = [];
  for (const key of PROSE_KEYS) {
    const text = proseOf(detail[key]);
    if (text) parts.push(text);
  }
  if (Array.isArray(detail.errors)) {
    const errors = detail.errors.map(proseOf).filter((e): e is string => Boolean(e));
    if (errors.length > 0) parts.push(cap(errors.slice(0, 2).join('; ')));
  }
  return parts;
}

const PROSE_KEYS = ['summary', 'message', 'text', 'body', 'detail', 'error', 'configError'];
const ALWAYS_HANDLED = ['html', 'errors', 'crossed', 'job_name', 'recipient_email'];
const COUNTED_KEYS = [
  'missing_class_ids',
  'invalid_entry_ids',
  'waitlisted_cart_item_ids',
  'denied_cart_item_ids',
  'failed_cart_item_ids',
];
const EMAIL_KEYS = ['email_action_type', 'email_type', 'failure_category', 'delivery_status'];

/** A prose key said something: nested objects would only repeat its figures. */
function hasProse(detail: Detail): boolean {
  return proseParts(detail).length > 0;
}

/** The keys the named phrases above already said; everything else is humanized. */
function handledKeys(detail: Detail): Set<string> {
  const handled = new Set<string>([...ALWAYS_HANDLED, ...COUNTED_KEYS]);
  for (const key of PROSE_KEYS) if (typeof detail[key] === 'string') handled.add(key);
  for (const key of EMAIL_KEYS) if (typeof detail[key] === 'string') handled.add(key);
  for (const key of ['amount_cents', 'paid_amount_cents']) {
    if (typeof detail[key] === 'number') handled.add(key);
  }
  if (isKnownRefundKind(detail.kind)) handled.add('kind');
  if (typeof detail.reason === 'string' && KNOWN_REFUND_REASONS.includes(detail.reason)) {
    handled.add('reason');
  }
  return handled;
}

/**
 * What an alert's detail says, in plain words, as one line; empty only when it
 * has nothing a person could read. Parts are joined with " · ".
 *
 * The `html` key is the email body: it is shown only as the last resort, when
 * no other key said anything, so a row with a `kind` and an amount never
 * repeats itself with the email's text.
 */
export function describeAlertDetail(detail: Detail | null): string {
  if (!detail) return '';
  const parts: string[] = [];
  if (isKnownRefundKind(detail.kind)) parts.push(refundKindLabel(detail.kind));
  parts.push(...moneyParts(detail));
  if (typeof detail.reason === 'string' && KNOWN_REFUND_REASONS.includes(detail.reason)) {
    parts.push(refundReasonText({ reason: detail.reason, kind: 'unfulfilled_charge' }));
  }
  parts.push(...countedParts(detail), ...emailParts(detail), ...proseParts(detail));
  const job = words(detail.job_name);
  if (job) parts.push(`Scheduled job: ${job}`);
  parts.push(...humanizeRemainingDetail(detail, handledKeys(detail), hasProse(detail)));
  if (parts.length === 0) {
    const fallback = htmlSentence(detail.html);
    if (fallback) parts.push(fallback);
  }
  return parts.join(' · ');
}

/**
 * One detail entry as raw "key: value" text for the "Technical details"
 * panel, or null when there is nothing to show. This is the diagnostic view an
 * admin opens on purpose; the row itself never prints it.
 */
export function technicalDetailEntryText(key: string, value: unknown): string | null {
  if (value === null) return null;
  const text = toPlainText(value);
  if (!text) return null;
  return MESSAGE_KEYS.test(key) ? text : `${key}: ${text}`;
}
