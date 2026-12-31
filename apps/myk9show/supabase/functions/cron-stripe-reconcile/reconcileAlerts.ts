// What the operator reads for each difference the nightly Stripe check finds (MYK9-1957).
// One alert row per difference, keyed `stripe-reconcile-<kind>-<id>`, so a difference that
// lasts several nights keeps one open row. The night's new differences share one email
// (MYK9-2850): differenceDigest.
import { DEFAULT_SITE_URL } from '../_shared/clubMoneyEmails.ts';
import { usd } from './compare.ts';
import type { Difference, DifferenceSide } from './reconcileTypes.ts';

const KIND_LABEL: Record<Difference['kind'], string> = {
  charge: 'charge',
  refund: 'refund',
  transfer: 'payout transfer',
  dispute: 'dispute',
};

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function sideLine(label: string, side: DifferenceSide | null): string {
  if (!side) return `<li>${label}: no record</li>`;
  const state = side.state ? `, ${escapeHtml(side.state)}` : '';
  return `<li>${label}: <code>${escapeHtml(side.ref)}</code>, ${usd(side.amountCents)}${state}</li>`;
}

function differenceSubject(difference: Difference): string {
  return `Stripe check: a ${KIND_LABEL[difference.kind]} does not match the app's records`;
}

function differenceBody(difference: Difference): string {
  return (
    `<p>${escapeHtml(difference.summary)}</p>` +
    `<ul>${sideLine('Stripe', difference.stripe)}${sideLine('App', difference.app)}</ul>`
  );
}

/** First in the email (MYK9-3846): an open difference is not emailed a second time. */
const SENT_ONCE =
  '<p><strong>This is the only email about this.</strong> Its alert stays open on ' +
  `<a href="${DEFAULT_SITE_URL}/admin/health">System Health</a>, with no further email, while ` +
  'the difference remains.</p>';

function footer(mode: string): string {
  return (
    `<p>Found by the nightly Stripe check (${escapeHtml(mode)} mode). Nothing was changed, ` +
    'refunded or sent. Compare both records and correct the one that is wrong; if it is the ' +
    'app’s record, ask a developer. Closing an alert before the record is corrected brings ' +
    'it back the next night.</p>'
  );
}

export function differenceAlert(difference: Difference, mode: string) {
  return {
    subject: differenceSubject(difference),
    html: differenceBody(difference) + footer(mode),
    dedupeKey: `stripe-reconcile-${difference.kind}-${difference.id}`,
    detail: {
      kind: difference.kind,
      problem: difference.problem,
      summary: difference.summary,
      stripe: difference.stripe,
      app: difference.app,
      mode,
    },
  };
}

/** A difference for the summary email; `saved` false when its alert row was not stored. */
export interface DigestEntry {
  difference: Difference;
  saved: boolean;
}

const NOT_SAVED =
  '<p><strong>This alert could not be saved, so it is not on System Health; this email ' +
  'is its only record.</strong></p>';

function entryBody({ difference, saved }: DigestEntry): string {
  return differenceBody(difference) + (saved ? '' : NOT_SAVED);
}

/** Only when every row was saved: an unsaved difference is emailed again tomorrow. */
function opening(entries: DigestEntry[]): string {
  return entries.every(e => e.saved) ? SENT_ONCE : '';
}

/**
 * One email for the night's new differences (MYK9-2850), listing every one. One difference
 * reads as its own alert did; several are numbered under one subject.
 */
export function differenceDigest(entries: DigestEntry[], mode: string) {
  if (entries.length === 0) return null;
  if (entries.length === 1) {
    const only = entries[0]!;
    return {
      subject: differenceSubject(only.difference),
      html: opening(entries) + entryBody(only) + footer(mode),
    };
  }
  return {
    subject: `Stripe check: ${entries.length} records differ from the app's records`,
    html:
      opening(entries) +
      `<p>The nightly Stripe check found ${entries.length} new differences.</p>` +
      `<ol>${entries.map(e => `<li>${entryBody(e)}</li>`).join('')}</ol>` +
      footer(mode),
  };
}

export function runFailureAlert(reason: string, now: Date) {
  return {
    subject: 'Stripe check could not finish',
    html:
      `<p>The nightly check of the app's money records against Stripe stopped: ${escapeHtml(reason)}.</p>` +
      '<p>Nothing was compared, changed, refunded or sent. It runs again tomorrow at 03:30 UTC; ' +
      'until then the System Health page shows it as failed.</p>',
    dedupeKey: `stripe-reconcile-run-${now.toISOString().slice(0, 10)}`,
  };
}
