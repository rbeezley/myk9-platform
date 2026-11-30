/**
 * Shared rendering rules for operator-alert `detail` JSON (MYK9-2538 PR 2b).
 *
 * `describeAlertDetail` is the ONE place a detail object becomes words. The
 * admin dashboard's triage queue (summarizeAlertDetail) and the System health
 * alerts list (formatAlertDetail) both call it, so the two surfaces cannot
 * disagree about how an alert reads.
 *
 * It is an allowlist. A key it knows becomes a plain sentence; a key it does
 * not know (and every identifier: payment intents, sessions, cart and refund
 * ids) prints nothing, never "key: value". The raw field-by-field text still
 * exists, behind the "Technical details" button, as `technicalDetailEntryText`.
 *
 * Keys the alert writers put in `detail` (edge functions and migrations):
 *   words:      kind, amount_cents, paid_amount_cents, reason, summary, message,
 *               text, body, detail, error, configError, errors, html (fallback)
 *   counted:    missing_class_ids, invalid_entry_ids, waitlisted_cart_item_ids,
 *               denied_cart_item_ids, failed_cart_item_ids, crossed
 *   email:      email_action_type, email_type, failure_category, delivery_status,
 *               recipient_email
 *   job:        job_name
 *   not shown (ids, timestamps and internals): refund_request_id,
 *               payment_intent_id, checkout_session_id, stripe_refund_id,
 *               stripe_account_id, stripe_event_created_at, club_id, cart_id,
 *               showId, paymentIntentId, entryIds, eventId, resend_message_id,
 *               lifecycle, live_subject, stale_reason, cart_status, problem,
 *               stripe, app, mode, counts, thresholds, emailed, results, code,
 *               resolution_note
 */
import { formatCents } from '@/lib/format/cents';
import { refundKindLabel } from './refundRequestsPresentation';
import { KNOWN_REFUND_REASONS, refundReasonText } from './refundRequestNames';

type Detail = Record<string, unknown>;

/** Keys whose value IS the message; prefixing them ("html: …") is noise. */
const MESSAGE_KEYS = /^(html|message|text|body|detail)$/i;

/** Longest value a detail line renders before truncating. */
const DETAIL_VALUE_MAX_CHARS = 120;

/**
 * Values can arrive as rendered markup (production alerts store serialized
 * HTML under an `html` key) or as nested objects. Show the sentence, never the
 * serialization, and never `[object Object]`.
 *
 * The tag pattern deliberately requires a letter after `<`, so prose such as
 * "cpu < 80 and mem > 90" survives while `<p>` / `</code>` / `<br/>` do not.
 */
function toPlainText(value: unknown): string {
  let text: string;
  if (value !== null && typeof value === 'object') {
    try {
      text = JSON.stringify(value);
    } catch {
      text = String(value);
    }
  } else {
    text = String(value);
  }

  return text
    .replace(/<\/?[a-z][^>]*>/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function cap(text: string): string {
  return text.length > DETAIL_VALUE_MAX_CHARS ? `${text.slice(0, DETAIL_VALUE_MAX_CHARS)}…` : text;
}

/** A string value as capped plain text, or null (not a string, or nothing left). */
function proseOf(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = toPlainText(value);
  return text ? cap(text) : null;
}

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

/**
 * Existing alerts store the payout writer's HTML, not structured amounts.
 * Recognize only its complete sentence; never infer amounts from arbitrary
 * diagnostics. The original stays available through the technical text.
 */
function htmlSentence(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = toPlainText(value);
  if (!text) return null;
  const mismatch = text.match(
    /^Show [\da-f-]{36} was reconciled to existing transfer tr_\w+ for (\$[\d,]+\.\d{2}), but today's recompute from entries says (\$[\d,]+\.\d{2}) is owed\./i
  );
  if (mismatch) {
    return `Existing payout: ${mismatch[1]}. Recalculated amount owed: ${mismatch[2]}. Review this payout before resolving.`;
  }
  return cap(text);
}

function isKnownRefundKind(kind: unknown): kind is string {
  return typeof kind === 'string' && refundKindLabel(kind) !== refundKindLabel('');
}

function moneyParts(detail: Detail, refundShaped: boolean): string[] {
  const parts: string[] = [];
  const amount = detail.amount_cents;
  if (typeof amount === 'number' && Number.isFinite(amount)) {
    parts.push(
      refundShaped ? `${formatCents(amount)} is owed back` : `Amount: ${formatCents(amount)}`
    );
  }
  const paid = detail.paid_amount_cents;
  if (typeof paid === 'number' && Number.isFinite(paid)) {
    parts.push(`Paid: ${formatCents(paid)}`);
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
  for (const key of ['summary', 'message', 'text', 'body', 'detail', 'error', 'configError']) {
    const text = proseOf(detail[key]);
    if (text) parts.push(text);
  }
  if (Array.isArray(detail.errors)) {
    const errors = detail.errors.map(proseOf).filter((e): e is string => Boolean(e));
    if (errors.length > 0) parts.push(cap(errors.slice(0, 2).join('; ')));
  }
  return parts;
}

/**
 * What an alert's detail says, in plain words, as one line; empty when it says
 * nothing a person could read. Parts are joined with " · ".
 *
 * The `html` key is the email body: it is shown only as the last resort, when
 * no structured key said anything, so a row with a `kind` and an amount never
 * repeats itself with ids from the email.
 */
export function describeAlertDetail(detail: Detail | null): string {
  if (!detail) return '';
  const refundShaped =
    isKnownRefundKind(detail.kind) || typeof detail.refund_request_id === 'string';
  const parts: string[] = [];
  if (isKnownRefundKind(detail.kind)) parts.push(refundKindLabel(detail.kind));
  parts.push(...moneyParts(detail, refundShaped));
  if (typeof detail.reason === 'string' && KNOWN_REFUND_REASONS.includes(detail.reason)) {
    parts.push(refundReasonText({ reason: detail.reason, kind: 'unfulfilled_charge' }));
  }
  parts.push(...countedParts(detail), ...emailParts(detail), ...proseParts(detail));
  const job = words(detail.job_name);
  if (job) parts.push(`Scheduled job: ${job}`);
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
