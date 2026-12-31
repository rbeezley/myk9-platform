// MYK9-3845: the payout run's alerts speak to a site admin. None asks them to
// read a table, and each says where to look in admin.
import { describe, expect, it } from 'vitest';
import { payoutReminderHref } from '../../../src/features/admin-system-health/payoutReminder';
import {
  refuseUnknownKeyMode,
  reportClubReadError,
  reportLedgerWriteError,
  reportLookupError,
  reportReconcileError,
  reportUncertainTransfer,
} from './payoutAlerts';
import { run } from './payoutTestWorld';

const SITE = 'https://example.test';
const show = { id: 'show-1', name: 'Fall Trial', club_id: 'club-1' };
const transfer = { id: 'tr_1', amount: 5000, destination: 'acct_1', amountReversed: 0 };
const summary = () => run({ amounts: [5000] }).summary;

async function bodyOf(
  report: (deps: Parameters<typeof reportLookupError>[0]) => Promise<unknown>
): Promise<string> {
  const bodies: string[] = [];
  await report({
    siteUrl: SITE,
    alertAdmin: async (_subject, html) => {
      bodies.push(html);
    },
  });
  return bodies[0] ?? '';
}

describe('payout run alert wording', () => {
  it.each([
    ['lookup error', d => reportLookupError(d, summary(), show, 'down', 'open')],
    ['unknown key mode', d => refuseUnknownKeyMode(d, 'unknown')],
    ['not recorded', d => reportReconcileError(d, summary(), show, transfer, 'x', false, 'row-1')],
    ['ledger write', d => reportLedgerWriteError(d, summary(), show, 'park a payout', 'x')],
    ['club read', d => reportClubReadError(d, summary(), show, 'club_stripe_accounts', 'x')],
    ['uncertain', d => reportUncertainTransfer(d, summary(), show, 5000, 'x', 'row-1')],
  ] as [string, Parameters<typeof bodyOf>[0]][])(
    '%s: links to admin and names no table',
    async (_label, report) => {
      const html = await bodyOf(report);
      expect(html).toContain(`href="${SITE}/admin/payouts`);
      expect(html).not.toMatch(/show_payouts|club_stripe_accounts|transfer_group|cron-process/);
    }
  );

  it('links to the one payout when its record is known', async () => {
    const html = await bodyOf(d => reportUncertainTransfer(d, summary(), show, 5000, 'x', 'row-1'));
    expect(html).toContain(`href="${SITE}${payoutReminderHref('row-1')}"`);
  });
});
