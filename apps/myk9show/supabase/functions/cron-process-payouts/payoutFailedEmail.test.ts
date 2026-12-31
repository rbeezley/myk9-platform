// MYK9-3839: the "Payout FAILED" email speaks to a site admin, so it names no
// table and links to the payout it is about.
import { describe, expect, it } from 'vitest';
import { payoutReminderHref } from '../../../src/features/admin-system-health/payoutReminder';
import { payoutFailureLookNote } from './payoutCopy';
import { run } from './payoutTestWorld';

const refused = () =>
  Object.assign(new Error('No such destination'), { type: 'StripeInvalidRequestError' });

async function emailFor(brakeOn: boolean) {
  const world = run({ amounts: [5000], brakeOn, transferError: refused() });
  await world.go();
  const call = world.alertAdmin.mock.calls.find(c => c[0] === 'Payout FAILED: Fall Trial');
  return call?.[1] as string;
}

describe('the failed-payout email', () => {
  it.each([true, false])('brake %s: links to this payout and names no table', async brakeOn => {
    const html = await emailFor(brakeOn);
    expect(html).toContain(`href="https://example.test${payoutReminderHref('row-1')}"`);
    expect(html).toContain('Stripe dashboard');
    expect(html).not.toContain('show_payouts');
  });

  it('links to the Payouts page when no payout record was claimed', () => {
    const html = payoutFailureLookNote('https://example.test/', null);
    expect(html).toContain('href="https://example.test/admin/payouts"');
  });

  it('uses the live site when the site address is not set', () => {
    const html = payoutFailureLookNote(undefined, 'row-1');
    expect(html).toContain('href="https://myk9show.com/admin/payouts?payout=row-1');
  });

  it('leaves the insufficient-balance deferral alone', async () => {
    const world = run({
      amounts: [5000],
      brakeOn: false,
      transferError: new Error('Insufficient funds: balance_insufficient'),
    });
    await world.go();
    const html = world.alertAdmin.mock.calls[0]?.[1] as string;
    expect(html).not.toContain('/admin/payouts');
  });
});
