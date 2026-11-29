// What the operator reads for each difference the nightly Stripe check finds (MYK9-1957).
// One alert per difference, keyed `stripe-reconcile-<kind>-<id>`, so a difference that lasts
// several nights keeps one open row and sends one email (skipEmailOnDuplicate).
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

export function differenceAlert(difference: Difference, mode: string) {
  const label = KIND_LABEL[difference.kind];
  return {
    subject: `Stripe check: a ${label} does not match the app's records`,
    html:
      `<p>${escapeHtml(difference.summary)}</p>` +
      `<ul>${sideLine('Stripe', difference.stripe)}${sideLine('App', difference.app)}</ul>` +
      `<p>Found by the nightly Stripe check (${escapeHtml(mode)} mode). Nothing was changed, ` +
      'refunded or sent. Compare both records and correct the one that is wrong; the alert ' +
      'stays open, with no further email, while the difference remains.</p>',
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
