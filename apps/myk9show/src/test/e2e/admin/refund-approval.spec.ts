import { expect, test, type Locator, type Page } from '@playwright/test';
import { signInAsAdmin, TEST_USERS } from '../helpers/testUsers';

/**
 * MYK9-2538 testing phase: a site admin approves a waiting refund.
 *
 * Target counts from the issue: 2 screens and 3 clicks plus the password, with no
 * scroll. The real site-admin sign-in, route guard, step-up dialog and auth server
 * run for real. Only the data is a fixture: one waiting refund request, the
 * names it points at, and the stripe-approve-refund edge function, which is
 * intercepted so no Stripe call can happen. Nothing is written to any database.
 *
 * Refunds are never automatic: every test here proves no approval request
 * leaves the browser until a person confirms it.
 */

const REFUND_ID = '0e2e0000-0000-4000-8000-000000000001';
const SHOW_ID = '0e2e0000-0000-4000-8000-000000000002';
const CART_ID = '0e2e0000-0000-4000-8000-000000000003';
const ALERT_ID = '0e2e0000-0000-4000-8000-000000000004';
const SHOW_NAME = 'Refund Fixture Trial';
const CLUB_NAME = 'Refund Fixture Kennel Club';
const EXHIBITOR_NAME = 'Pat Fixture';
const ALERT_TITLE = 'Refund waiting for approval (fixture)';
const REFUND_AMOUNT = '$50.00';

function jsonResponse(body: unknown) {
  return {
    status: 200,
    contentType: 'application/json',
    headers: { 'content-range': '0-0/1' },
    body: JSON.stringify(body),
  };
}

interface ApprovalCall {
  method: string;
  refundRequestId: string | undefined;
  bearer: string | null;
}

interface Fixture {
  /** Every POST that reached stripe-approve-refund, in order. */
  calls: ApprovalCall[];
  /** The POSTs the fixture function answered with a success. */
  approved: ApprovalCall[];
}

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': 'POST, OPTIONS',
};

/**
 * The reads the dashboard and /admin/payouts make for one waiting refund, and the
 * approve function itself. The fixture function behaves like the real one: it
 * refuses a token that has not re-authenticated recently with step_up_required
 * (_shared/stepUpReauth.ts), then succeeds once the request is replayed under a
 * different (fresh) token. Its success body is the real shape (refundApproval.ts).
 */
async function installFixture(page: Page): Promise<Fixture> {
  const fixture: Fixture = { calls: [], approved: [] };
  let queueOpen = true;
  let refusedToken: string | null = null;

  await page.route('**/rest/v1/**', async route => {
    const pathname = new URL(route.request().url()).pathname;
    if (pathname.endsWith('/refund_requests')) {
      await route.fulfill(
        jsonResponse(
          queueOpen
            ? [
                {
                  id: REFUND_ID,
                  kind: 'unfulfilled_charge',
                  status: 'pending',
                  amount_cents: 5000,
                  reason: 'full_make_whole',
                  stripe_payment_intent_id: 'pi_e2e_fixture',
                  stripe_checkout_session_id: 'cs_e2e_fixture',
                  created_at: new Date(Date.now() - 3_600_000).toISOString(),
                  last_failure: null,
                  show_id: SHOW_ID,
                  cart_id: CART_ID,
                  entry_payment_link_id: null,
                },
              ]
            : []
        )
      );
      return;
    }
    if (pathname.endsWith('/operator_alerts')) {
      await route.fulfill(
        jsonResponse([
          {
            id: ALERT_ID,
            created_at: new Date(Date.now() - 3_000_000).toISOString(),
            source: 'stripe-webhook',
            severity: 'error',
            title: ALERT_TITLE,
            detail: { refund_request_id: REFUND_ID },
            dedupe_key: `refund-request-${REFUND_ID}`,
            resolved_at: null,
            resolved_by: null,
          },
        ])
      );
      return;
    }
    if (pathname.endsWith('/shows')) {
      await route.fulfill(
        jsonResponse([
          {
            id: SHOW_ID,
            name: SHOW_NAME,
            club_id: '0e2e0000-0000-4000-8000-000000000005',
            end_date: '2026-06-13',
            club: { name: CLUB_NAME },
          },
        ])
      );
      return;
    }
    if (pathname.endsWith('/entry_carts')) {
      await route.fulfill(
        jsonResponse([
          { id: CART_ID, exhibitor: { person: { first_name: 'Pat', last_name: 'Fixture' } } },
        ])
      );
      return;
    }
    if (
      pathname.endsWith('/entries') ||
      pathname.endsWith('/show_payouts') ||
      pathname.endsWith('/rpc/financial_reconciliation_payouts')
    ) {
      await route.fulfill(jsonResponse([]));
      return;
    }
    await route.continue();
  });

  await page.route('**/functions/v1/stripe-approve-refund', async route => {
    const request = route.request();
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: CORS });
      return;
    }
    const bearer = request.headers()['authorization']?.replace(/^Bearer\s+/i, '') ?? null;
    const call: ApprovalCall = {
      method: request.method(),
      refundRequestId: (request.postDataJSON() as { refund_request_id?: string } | null)
        ?.refund_request_id,
      bearer,
    };
    fixture.calls.push(call);
    refusedToken ??= bearer;
    if (bearer === refusedToken) {
      await route.fulfill({
        status: 403,
        contentType: 'application/json',
        headers: CORS,
        body: JSON.stringify({ error: 'step_up_required' }),
      });
      return;
    }
    fixture.approved.push(call);
    queueOpen = false;
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: CORS,
      body: JSON.stringify({ outcome: 'refunded', refund_id: 're_e2e_fixture' }),
    });
  });

  return fixture;
}

/** The pathnames the main frame sits on, from now on (a hash change is not a new screen). */
function recordScreens(page: Page): Set<string> {
  const screens = new Set<string>([new URL(page.url()).pathname]);
  page.on('framenavigated', frame => {
    if (frame === page.mainFrame()) screens.add(new URL(frame.url()).pathname);
  });
  return screens;
}

async function openDashboardWithFixture(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  const fixture = await installFixture(page);
  await signInAsAdmin(page, '/admin/dashboard');
  await expect(page).toHaveURL(/\/admin\/dashboard/);
  return fixture;
}

test.describe('Refund approval (MYK9-2538)', () => {
  test('a waiting refund is approved in 2 screens and 3 clicks plus the password, with no scroll', async ({
    page,
  }) => {
    const fixture = await openDashboardWithFixture(page);
    const screens = recordScreens(page);
    let clicks = 0;
    const click = async (target: Locator) => {
      clicks += 1;
      await target.click();
    };

    // Screen 1, click 1: the dashboard's money item opens the block directly.
    const item = page.getByText(ALERT_TITLE).first();
    await expect(item).toBeVisible();
    const itemRow = item.locator('xpath=ancestor::div[.//a or .//button][1]');
    const opener = itemRow.getByRole('link', { name: 'Open Waiting for you' });
    await expect(opener).toHaveAttribute('href', '/admin/payouts#waiting-for-you');
    await click(opener);

    // Screen 2: the block is in view with no scroll, and the row says who, what and why.
    await expect(page).toHaveURL(/\/admin\/payouts#waiting-for-you$/);
    const block = page.locator('#waiting-for-you');
    await expect(block.getByRole('heading', { name: 'Waiting for you' })).toBeVisible();
    const row = block.getByTestId('waiting-refund');
    await expect(row).toHaveCount(1);
    await expect(row).toContainText(SHOW_NAME);
    await expect(row).toContainText(CLUB_NAME);
    await expect(row).toContainText(REFUND_AMOUNT);
    await expect(row).toContainText(EXHIBITOR_NAME);
    await expect(row).toContainText('None of the entries paid for could be accepted');
    await expect(row).not.toContainText('full_make_whole');
    await expect(row).not.toContainText('kind:');

    const approve = row.getByRole('button', { name: 'Approve refund' });
    await expect(approve).toBeVisible();
    // The person never scrolls. The page's own hash landing places the block under the header
    // (a few dozen pixels), and Approve is whole inside the viewport at landing and again
    // right before it is clicked, after the page has settled.
    const viewport = page.viewportSize();
    expect(viewport).not.toBeNull();
    const expectInViewport = async (when: string) => {
      const box = await approve.boundingBox();
      expect(box, `${when}: Approve has a box`).not.toBeNull();
      expect(box!.y, `${when}: Approve starts inside the viewport`).toBeGreaterThanOrEqual(0);
      expect(box!.y + box!.height, `${when}: Approve ends inside the viewport`).toBeLessThanOrEqual(
        viewport!.height
      );
    };
    await expectInViewport('at landing');
    expect(await page.evaluate(() => window.scrollY), 'only the header offset').toBeLessThan(100);
    await expectInViewport('before click 2');

    // Click 2 opens the confirmation. Nothing has been sent.
    await click(approve);
    const dialog = page.getByRole('alertdialog');
    await expect(dialog.getByRole('heading', { name: `Refund ${REFUND_AMOUNT}?` })).toBeVisible();
    expect(fixture.calls, 'nothing is sent before the confirm click').toHaveLength(0);

    // Click 3 confirms. The server asks for the password; still nothing approved.
    await click(dialog.getByRole('button', { name: `Refund ${REFUND_AMOUNT}` }));
    const stepUp = page.getByRole('dialog', { name: 'Confirm your password to continue' });
    await expect(stepUp).toBeVisible();
    expect(fixture.calls, 'one request, refused for want of a recent sign-in').toHaveLength(1);
    expect(fixture.approved, 'no refund approved before the password').toHaveLength(0);

    // The password is the admin's own, from the e2e fixture config; Enter, not a fourth click.
    await stepUp.getByLabel('Password').fill(TEST_USERS.SITE_ADMIN.password);
    await page.keyboard.press('Enter');

    await expect(page.getByText(`Refunded ${REFUND_AMOUNT} to the payer's card.`)).toBeVisible();
    await expect(block.getByText('Nothing is waiting for your approval.')).toBeVisible();

    expect(fixture.approved, 'exactly one approval went out').toHaveLength(1);
    expect(fixture.approved[0]?.refundRequestId).toBe(REFUND_ID);
    expect(fixture.calls, 'the refusal and its replay, both for this refund').toHaveLength(2);
    expect(fixture.calls.map(call => call.refundRequestId)).toEqual([REFUND_ID, REFUND_ID]);
    expect(fixture.calls[1]?.bearer, 'the replay carries the re-authenticated token').not.toBe(
      fixture.calls[0]?.bearer
    );

    expect(clicks).toBe(3);
    expect([...screens].sort()).toEqual(['/admin/dashboard', '/admin/payouts']);
  });

  test('cancelling the confirmation sends nothing', async ({ page }) => {
    const fixture = await openDashboardWithFixture(page);
    await page.goto('/admin/payouts#waiting-for-you');

    const row = page.locator('#waiting-for-you').getByTestId('waiting-refund');
    await row.getByRole('button', { name: 'Approve refund' }).click();
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancel' }).click();

    await expect(dialog).toBeHidden();
    await expect(row).toBeVisible();
    expect(fixture.calls, 'a cancelled confirmation sends no request').toHaveLength(0);
  });
});
