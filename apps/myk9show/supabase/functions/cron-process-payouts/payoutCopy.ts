// Operator-alert wording the payout run shares (MYK9-2170), kept apart from
// the flow so processShow and the Stripe reconciliation both use one copy.

import { DEFAULT_SITE_URL, escapeHtml } from '../_shared/clubMoneyEmails.ts';

const WAITS_AGAIN =
  'The next run recalculates this payout and it waits for approval again; nothing is sent until a site admin approves it.';

/**
 * MYK9-1959: with the brake off, a club's first live payout still waits for
 * approval (claim_show_payout_for_send), and so does its retry, until the club
 * has a completed live payout. The run does not know at alert time whether the
 * failed send was a first payout, so brake-off copy says both outcomes.
 */
const FIRST_PAYOUT_WAITS =
  'If this was the club’s first live payout, the retry instead waits for a site admin’s approval.';

/**
 * What happens after a failed attempt, true in both brake modes: with the
 * brake on, the retry row is recalculated and waits for approval again.
 */
export function payoutRetryNote(
  kind: 'balance_delay' | 'transfer_failed' | 'stale_processing',
  brakeOn: boolean
): string {
  if (kind === 'balance_delay') {
    const delay =
      'This is the expected card-clearing delay. Show-day payments take ~2 business days to become available.';
    return brakeOn
      ? `<p>${delay} ${WAITS_AGAIN}</p>`
      : `<p>${delay} Tomorrow’s run retries automatically. ${FIRST_PAYOUT_WAITS}</p>`;
  }
  if (kind === 'transfer_failed') {
    return brakeOn
      ? `<p>${WAITS_AGAIN}</p>`
      : `<p>This will retry tomorrow. ${FIRST_PAYOUT_WAITS}</p>`;
  }
  const reconcile =
    'checks Stripe for an existing transfer for this show (transfer_group) and reconciles instead of paying twice.';
  return brakeOn
    ? `<p>${WAITS_AGAIN} Before any send, the run ${reconcile}</p>`
    : `<p>Before re-sending, the next run ${reconcile} ${FIRST_PAYOUT_WAITS}</p>`;
}

/**
 * What the operator does about a transfer Stripe refused (MYK9-3839). The link
 * is the app's `payoutReminderHref` (MYK9-3745); a test holds the two together.
 */
export function payoutFailureLookNote(
  siteUrl: string | undefined,
  payoutId: string | null
): string {
  const what = payoutId ? 'See this payout’s status' : 'Open the Payouts page';
  const query = payoutId ? `?payout=${encodeURIComponent(payoutId)}#waiting-for-you` : '';
  const url = `${(siteUrl || DEFAULT_SITE_URL).replace(/\/+$/, '')}/admin/payouts${query}`;
  return `<p>A failure like this usually needs a person to look. <a
    href="${escapeHtml(url)}">${what} in admin</a>, then check the club’s account in the Stripe dashboard.</p>`;
}
