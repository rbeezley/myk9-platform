import { expect, test, type Page, type Route } from '@playwright/test';
import { signInAsAdmin } from '../helpers/testUsers';

/**
 * MYK9-3802: a payout reminder on /admin/dashboard leads to the one decision it
 * names (MYK9-3745). Real sign-in and route guard; the alert, payout and ledger
 * reads are fixtures. Nothing here presses Approve, Hold or Resolve.
 */
const PAYOUT_A = 'a1111111-1111-4111-8111-111111111111';
const PAYOUT_B = 'b2222222-2222-4222-8222-222222222222';
/** A reminder whose payout row has been removed. */
const PAYOUT_REMOVED = 'c3333333-3333-4333-8333-333333333333';

const PAYOUT_GONE = 'This payout record no longer exists, so there is nothing to approve for it.';
const REMINDER_TITLE = 'Payout waiting for your approval';

const WAITING = [
  { payoutId: PAYOUT_A, showId: 'e2e-reminder-show-a', account: 'acct_e2e_a', cents: 4100 },
  { payoutId: PAYOUT_B, showId: 'e2e-reminder-show-b', account: 'acct_e2e_b', cents: 6200 },
];

const json = (body: unknown) => ({
  status: 200,
  contentType: 'application/json',
  headers: { 'content-range': '0-0/1' },
  body: JSON.stringify(body),
});

const reminder = (id: string, payoutId: string, minutesAgo: number) => ({
  id,
  created_at: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
  source: 'cron-process-payouts',
  severity: 'warn',
  title: REMINDER_TITLE,
  detail: { message: 'Reminder Handoff Trial is waiting.' },
  dedupe_key: `payout-awaiting-approval-${payoutId}`,
  resolved_at: null,
  resolved_by: null,
});

interface Reads {
  /** The ledger's read: answers, fails, or waits for `release`. */
  ledger: 'ok' | 'fail' | 'held';
  release: () => void;
}

async function mockReads(page: Page): Promise<Reads> {
  let release = () => {};
  const released = new Promise<void>(resolve => {
    release = resolve;
  });
  const reads: Reads = { ledger: 'ok', release: () => release() };
  const nowIso = new Date().toISOString();
  // Oldest first is the dashboard's order: A, then B.
  const alerts = [
    reminder('e2e-reminder-removed', PAYOUT_REMOVED, 5),
    reminder('e2e-reminder-b', PAYOUT_B, 20),
    reminder('e2e-reminder-a', PAYOUT_A, 40),
  ];

  const fixtures: Record<string, unknown[]> = {
    operator_alerts: alerts,
    system_health_snapshots: [
      {
        id: 'e2e-reminder-snapshot',
        created_at: nowIso,
        source: 'daily-health-check',
        overall_status: 'ok',
        checks: [
          {
            key: 'fixture',
            label: 'Fixture check',
            status: 'ok',
            detail: 'agrees',
            verification: 'proven',
            checked_at: nowIso,
          },
        ],
        run_duration_ms: 1500,
      },
    ],
    support_tickets: [],
    role_requests: [],
    refund_requests: [],
    // Both shows and clubs read the same, so only the payout id tells them apart.
    shows: WAITING.map(({ showId }) => ({
      id: showId,
      name: 'Reminder Handoff Trial',
      club_id: 'e2e-reminder-club',
      end_date: '2026-06-13',
      club: { name: 'Reminder Kennel Club' },
    })),
    platform_settings: [
      { platform_fee_percent: 7, platform_fee_flat_cents: 0, platform_fee_min_cents: 0 },
    ],
  };

  const entries = WAITING.map(({ showId }) => ({
    id: `${showId}-entry`,
    show_id: showId,
    entry_status: 'accepted',
    entry_fee: 5000,
    payment_method: 'online',
    payment_status: 'paid',
    refund_amount: 0,
    refund_decision: null,
  }));

  const payouts = WAITING.map(({ payoutId, showId, account, cents }) => ({
    id: payoutId,
    show_id: showId,
    amount_cents: cents,
    status: 'awaiting_approval',
    stripe_transfer_id: null,
    completed_at: null,
    created_at: nowIso,
    destination: { stripe_account_id: account, payouts_enabled: true },
  }));

  const fulfill = async (route: Route) => {
    const url = new URL(route.request().url());
    const table = url.pathname.split('/').pop() ?? '';
    if (table === 'entries') {
      if (reads.ledger === 'fail') {
        await route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ message: 'fixture ledger failure' }),
        });
        return;
      }
      if (reads.ledger === 'held') await released;
      await route.fulfill(json(entries));
    } else if (table === 'show_payouts') {
      // The reminders' own status read asks by payout id; the ledger asks by show.
      const asked = url.searchParams.get('id');
      await route.fulfill(
        json(
          asked
            ? payouts.filter(p => asked.includes(p.id)).map(({ id, status }) => ({ id, status }))
            : payouts
        )
      );
    } else if (fixtures[table]) {
      await route.fulfill(json(fixtures[table]));
    } else {
      await route.continue();
    }
  };

  await page.route('**/rest/v1/**', fulfill);
  return reads;
}

const reminderLinks = (page: Page) => page.getByRole('link', { name: 'Open this payout' });
const approveButtons = (page: Page) => page.getByRole('button', { name: /^Approve up to / });
const holdButtons = (page: Page) => page.getByRole('button', { name: 'Hold', exact: true });

/** The marked card is this payout's, and it is the only one marked. */
async function expectMarked(page: Page, payoutId: string, account: string) {
  await expect(page).toHaveURL(new RegExp(`/admin/payouts\\?payout=${payoutId}#waiting-for-you$`));
  const marked = page.locator('[data-testid="waiting-payout"][aria-current="true"]');
  await expect(marked).toHaveCount(1);
  await expect(marked).toContainText(account);
  await expect(marked).toContainText(`(${payoutId.slice(0, 8)})`);
  await expect(marked).toBeFocused();
}

test.describe('Payout reminder handoff', () => {
  test('two reminders that read alike each open their own payout', async ({ page }) => {
    await mockReads(page);
    await signInAsAdmin(page, '/admin/dashboard');

    // The removed payout's reminder offers no third one.
    await expect(reminderLinks(page)).toHaveCount(2);
    for (const [index, { payoutId, account }] of WAITING.entries()) {
      await reminderLinks(page).nth(index).click();
      await expectMarked(page, payoutId, account);
      await expect(page.getByTestId('waiting-payout')).toHaveCount(2);
      await page.goBack();
      await expect(reminderLinks(page)).toHaveCount(2);
    }
  });

  test('a reminder for a removed payout says so and can be resolved', async ({ page }) => {
    await mockReads(page);
    await signInAsAdmin(page, '/admin/dashboard');

    await expect(page.getByText(`${PAYOUT_GONE} Resolve it on System health.`)).toBeVisible();
    // The services card has its own "Open system health", with no alert in the link.
    await page.locator('a[href="/admin/health?alert=e2e-reminder-removed"]').click();
    await expect(page).toHaveURL(/\/admin\/health\?alert=e2e-reminder-removed$/);

    const current = page.locator('#unresolved-alerts [aria-current="true"]');
    await expect(current).toContainText(PAYOUT_GONE);
    await expect(current.getByRole('button', { name: 'Resolve' })).toBeEnabled();
    await expect(current.getByRole('link', { name: 'Open this payout' })).toHaveCount(0);
  });

  test('Approve and Hold wait for the latest read of the queue', async ({ page, context }) => {
    const reads = await mockReads(page);
    await signInAsAdmin(page, '/admin/dashboard');

    await reminderLinks(page).first().click();
    await expect(approveButtons(page)).toHaveCount(2);
    for (const button of await approveButtons(page).all()) await expect(button).toBeEnabled();
    await page.goBack();

    // A second visit shows the last visit's cards while it reads again.
    reads.ledger = 'held';
    await reminderLinks(page).nth(1).click();
    await expect(page.getByText('Approve and Hold turn on when they arrive.')).toBeVisible();
    await expect(approveButtons(page)).toHaveCount(2);
    await expect(holdButtons(page)).toHaveCount(2);
    for (const button of [
      ...(await approveButtons(page).all()),
      ...(await holdButtons(page).all()),
    ]) {
      await expect(button).toBeDisabled();
    }

    reads.release();
    await expect(approveButtons(page).first()).toBeEnabled();
    await expect(holdButtons(page).first()).toBeEnabled();

    await context.setOffline(true);
    await expect(page.getByText(/they may be out of date/)).toBeVisible();
    for (const button of [
      ...(await approveButtons(page).all()),
      ...(await holdButtons(page).all()),
    ]) {
      await expect(button).toBeDisabled();
    }
    await context.setOffline(false);
  });

  test('a queue that is loading or unreadable offers no decision', async ({ page }) => {
    const reads = await mockReads(page);
    reads.ledger = 'held';
    await signInAsAdmin(page, `/admin/payouts?payout=${PAYOUT_A}#waiting-for-you`);

    await expect(
      page.getByRole('status', { name: 'Loading payouts waiting for approval' })
    ).toBeVisible();
    await expect(approveButtons(page)).toHaveCount(0);
    await expect(holdButtons(page)).toHaveCount(0);

    reads.ledger = 'fail';
    reads.release();
    await page.reload();
    await expect(
      page.getByRole('alert').filter({ hasText: 'read the payouts waiting for approval' })
    ).toBeVisible({ timeout: 30_000 });
    await expect(approveButtons(page)).toHaveCount(0);
    await expect(holdButtons(page)).toHaveCount(0);
    await expect(page.getByText('Nothing is waiting for your approval.')).toHaveCount(0);
  });
});
