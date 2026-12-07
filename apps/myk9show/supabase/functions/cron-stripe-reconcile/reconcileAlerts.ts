// What the operator reads for each difference the nightly Stripe check finds (MYK9-1957).
// One alert row per difference, keyed `stripe-reconcile-<kind>-<id>`, so a difference that
// lasts several nights keeps one open row. The night's new differences share one email
// (MYK9-2850): differenceDigest.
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

function footer(mode: string): string {
  return (
    `<p>Found by the nightly Stripe check (${escapeHtml(mode)} mode). Nothing was changed, ` +
    'refunded or sent. Compare both records and correct the one that is wrong. Each ' +
    'difference has its own alert on System Health; it stays open, with no further email, ' +
    'while the difference remains. Closing an alert before the record is corrected brings ' +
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

/** The most differences one summary email lists; the rest are on System Health. */
export const DIGEST_MAX_LISTED = 25;

/**
 * One email for the night's new differences (MYK9-2850). One difference reads as its own
 * alert did; several are numbered under one subject. Each still has its own alert row.
 */
export function differenceDigest(differences: Difference[], mode: string) {
  if (differences.length === 0) return null;
  if (differences.length === 1) {
    const { subject, html } = differenceAlert(differences[0]!, mode);
    return { subject, html };
  }
  const listed = differences.slice(0, DIGEST_MAX_LISTED);
  const rest = differences.length - listed.length;
  return {
    subject: `Stripe check: ${differences.length} records differ from the app's records`,
    html:
      `<p>The nightly Stripe check found ${differences.length} new differences.</p>` +
      `<ol>${listed.map(d => `<li>${differenceBody(d)}</li>`).join('')}</ol>` +
      (rest > 0 ? `<p>${rest} more are listed on System Health.</p>` : '') +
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
