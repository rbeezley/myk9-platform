import { expect, test, type Locator, type Page } from '@playwright/test';
import { signInAsAdmin, TEST_USERS } from '../helpers/testUsers';

/**
 * MYK9-2538 testing phase: a site admin approves a waiting refund.
 *
 * Target counts from the issue: 2 screens and 3 clicks plus the password, with no
 * scroll. The real site-admin sign-in, route guard, step-up dialog and auth server
 * run for real. Only the data is a fixture: one waiting refund request, the
 * names it points at, and the stripe-approve-refund edge function, which is
 * intercepted so no Stripe call can happen. No write reaches the backend through the
 * data API: the page-view analytics insert is answered locally and any other non-read is
 * recorded and answered with a 500. What still reaches the stack: the auth sign-in and
 * the password step-up, reads, the named read RPCs, and the pass-through metrics function.
 *
 * Refunds are never automatic: every test here proves no approval request
 * leaves the browser until a person confirms it, and that no database write and no
 * other edge function call happens on the way.
 *
 * The fixture refund is a cart_overflow request owed in full (full_make_whole), a
 * pairing the server writes. The payment-link kind (entry_payment_link, whose
 * exhibitor names come from the link's entries) is not exercised here.
 */

const REFUND_ID = '0e2e0000-0000-4000-8000-000000000001';
const SHOW_ID = '0e2e0000-0000-4000-8000-000000000002';
const CART_ID = '0e2e0000-0000-4000-8000-000000000003';
const ALERT_ID = '0e2e0000-0000-4000-8000-000000000004';
const SNAPSHOT_ID = '0e2e0000-0000-4000-8000-000000000006';
const SHOW_NAME = 'Refund Fixture Trial';
const CLUB_NAME = 'Refund Fixture Kennel Club';
const EXHIBITOR_NAME = 'Pat Fixture';
const ALERT_TITLE = 'Refund waiting for approval (fixture)';
const REFUND_AMOUNT = '$50.00';
// refundReasonText('full_make_whole') in refundRequestNames.ts. The row shows no kind label
// beyond the plain "Refund" badge.
const APPROVE_BODY = { refund_request_id: REFUND_ID };
const REASON_TEXT =
  'None of the entries paid for could be accepted, so what they cost is owed back.';
// An RPC is a POST, so each read-only RPC the app calls on these two screens is named here
// (the app's sign-in and permission loads, and the two financial reads). Any other RPC counts
// as a write.
const READ_RPCS = [
  'financial_reconciliation_summary',
  'financial_reconciliation_payouts',
  'get_account_today_entries',
  'get_effective_permissions',
  'get_own_entitlement_context',
  'get_shows_class_hide_counts',
  'get_shows_judges',
  'get_user_permissions',
  'get_user_roles',
].map(name => `/rest/v1/rpc/${name}`);
// The only insert the pages make on their own: the app's page-view analytics, which touches
// no money or queue table.
const EXPECTED_INSERTS = ['POST /rest/v1/analytics_events'];
// Edge functions the pages call by themselves, by exact name; everything else is recorded.
const PASS_THROUGH_FUNCTIONS = ['sentry-dashboard-metrics'];

function jsonResponse(body: unknown) {
  return {
    status: 200,
    contentType: 'application/json',
    headers: { 'content-range': '0-0/1' },
    body: JSON.stringify(body),
  };
}

/** The exact body of a POST to stripe-approve-refund. Never holds a token. */
type ApprovalBody = Record<string, unknown> | null;

interface Fixture {
  /** The body of every POST that reached stripe-approve-refund, in order. */
  calls: ApprovalBody[];
  /** The bodies the fixture function answered with a success. */
  approved: ApprovalBody[];
  /** `METHOD pathname` of every REST request that is not a read. Always empty here. */
  writes: string[];
  /** `METHOD function-name` of every edge-function call (preflights excluded). */
  functionCalls: string[];
  /** The approval went out under the token the password step-up signed in with. */
  replayUsedStepUpToken: boolean;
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
  const fixture: Fixture = {
    calls: [],
    approved: [],
    writes: [],
    functionCalls: [],
    replayUsedStepUpToken: false,
  };
  let queueOpen = true;
  let refusedToken: string | null = null;
  // The access token of the password sign-in that answers the refusal. Private to this function.
  let stepUpToken: Promise<string | null> | null = null;

  // The step-up confirms with supabase.auth.signInWithPassword (stepUpAuth.ts), which is
  // POST /auth/v1/token?grant_type=password. Only one that follows the first refusal counts.
  page.on('response', response => {
    const url = response.url();
    if (refusedToken === null || !url.includes('/auth/v1/token?grant_type=password')) return;
    stepUpToken = response
      .json()
      .then((body: { access_token?: string }) => body.access_token ?? null)
      .catch(() => null);
  });

  await page.route('**/rest/v1/**', async route => {
    const method = route.request().method();
    const pathname = new URL(route.request().url()).pathname;
    const isRead = method === 'GET' || method === 'HEAD';
    const isReadRpc = READ_RPCS.includes(pathname);
    if (!isRead && !isReadRpc) {
      // Never forwarded. The page-view insert is answered as done; anything else is recorded
      // and fails.
      if (EXPECTED_INSERTS.includes(`${method} ${pathname}`)) {
        await route.fulfill({ status: 201, body: '' });
        return;
      }
      fixture.writes.push(`${method} ${pathname}`);
      await route.fulfill({ status: 500, contentType: 'application/json', body: '{}' });
      return;
    }
    if (pathname.endsWith('/refund_requests')) {
      await route.fulfill(
        jsonResponse(
          queueOpen
            ? [
                {
                  id: REFUND_ID,
                  kind: 'cart_overflow',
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
    if (pathname.endsWith('/system_health_snapshots')) {
      // One fresh, passing run: no failing-check item, and not "no run recorded".
      const now = new Date().toISOString();
      await route.fulfill(
        jsonResponse([
          {
            id: SNAPSHOT_ID,
            created_at: now,
            source: 'cron-health-check',
            overall_status: 'ok',
            run_duration_ms: 35,
            checks: [
              {
                key: 'fixture_check',
                label: 'Fixture check',
                status: 'ok',
                detail: 'Passing.',
                checked_at: now,
                verification: 'proven',
              },
            ],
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
      pathname.endsWith('/support_tickets') ||
      pathname.endsWith('/role_requests') ||
      pathname.endsWith('/entries') ||
      pathname.endsWith('/show_payouts') ||
      pathname.endsWith('/rpc/financial_reconciliation_payouts')
    ) {
      await route.fulfill(jsonResponse([]));
      return;
    }
    await route.continue();
  });

  // Every edge function the pages call is recorded; only the approve function is answered,
  // and an unknown one fails loudly.
  await page.route('**/functions/v1/**', async route => {
    const request = route.request();
    const name = new URL(request.url()).pathname.split('/').pop();
    // The dashboard loads its service metrics on its own; it is read-only and moves no money.
    if (name && PASS_THROUGH_FUNCTIONS.includes(name)) {
      await route.continue();
      return;
    }
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: CORS });
      return;
    }
    fixture.functionCalls.push(`${request.method()} ${name}`);
    if (name !== 'stripe-approve-refund') {
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        headers: CORS,
        body: JSON.stringify({ error: 'not part of this fixture' }),
      });
      return;
    }
    const bearer = request.headers()['authorization']?.replace(/^Bearer\s+/i, '') ?? null;
    const call = request.postDataJSON() as ApprovalBody;
    fixture.calls.push(call);
    // The real function checks the token's `amr` timestamp (a password sign-in within 300
    // seconds, _shared/stepUpReauth.ts). This stands in for that: the first call is refused,
    // and the replay is approved only under the token the step-up's password sign-in returned.
    // The path where a just-signed-in admin is not asked for the password is not covered here.
    refusedToken ??= bearer;
    const signedInToken = stepUpToken ? await stepUpToken : null;
    if (!bearer || !signedInToken || bearer !== signedInToken) {
      await route.fulfill({
        status: 403,
        contentType: 'application/json',
        headers: CORS,
        body: JSON.stringify({ error: 'step_up_required' }),
      });
      return;
    }
    // What the Approve button sends (useApproveRefundRequest): the request id and no action.
    // Resolve without refund sends an `action`, and must never be answered as an approval.
    if (JSON.stringify(call) !== JSON.stringify(APPROVE_BODY)) {
      await route.fulfill({
        status: 400,
        contentType: 'application/json',
        headers: CORS,
        body: JSON.stringify({ error: 'unknown action' }),
      });
      return;
    }
    fixture.approved.push(call);
    fixture.replayUsedStepUpToken = true;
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

/** Fails unless the whole of `target` is inside the viewport, with no scrolling. */
async function expectInViewport(page: Page, target: Locator, label: string) {
  const viewport = page.viewportSize();
  if (!viewport) throw new Error('The page has no viewport size');
  const box = await target.boundingBox();
  if (!box) throw new Error(`${label}: no bounding box`);
  expect(box.y, `${label} starts inside the viewport`).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height, `${label} ends inside the viewport`).toBeLessThanOrEqual(
    viewport.height
  );
  expect(box.x, `${label} starts inside the viewport width`).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width, `${label} ends inside the viewport width`).toBeLessThanOrEqual(
    viewport.width
  );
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
    const needsALook = page
      .locator('section')
      .filter({ has: page.getByRole('heading', { name: 'Needs a look' }) });
    await expect(needsALook.getByText(ALERT_TITLE)).toBeVisible();
    // The refund is the only item: health, tickets and role requests are fixtures too.
    await expect(needsALook.getByText(/\b1 open item\b/)).toBeVisible();
    const opener = needsALook.getByRole('link', { name: 'Open Waiting for you' });
    await expect(opener).toHaveAttribute('href', '/admin/payouts#waiting-for-you');
    await expectInViewport(page, opener, 'The dashboard opener');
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
    await expect(row).toContainText(REASON_TEXT);
    await expect(row).not.toContainText('full_make_whole');
    await expect(row).not.toContainText('kind:');

    const approve = row.getByRole('button', { name: 'Approve refund' });
    await expect(approve).toBeVisible();
    // The person never scrolls. The page's own hash landing places the block under the header
    // (a few dozen pixels), and Approve is whole inside the viewport at landing and again
    // right before it is clicked, after the page has settled.
    await expectInViewport(page, approve, 'Approve at landing');
    expect(await page.evaluate(() => window.scrollY), 'only the header offset').toBeLessThan(100);
    await expectInViewport(page, approve, 'Approve before click 2');

    // Click 2 opens the confirmation. Nothing has been sent.
    await click(approve);
    const dialog = page.getByRole('alertdialog');
    await expect(dialog.getByRole('heading', { name: `Refund ${REFUND_AMOUNT}?` })).toBeVisible();
    expect(fixture.calls, 'nothing is sent before the confirm click').toHaveLength(0);
    expect(fixture.functionCalls, 'no edge function is called before the confirm').toEqual([]);
    expect(fixture.writes, 'no write before the confirm click').toEqual([]);

    const confirm = dialog.getByRole('button', { name: `Refund ${REFUND_AMOUNT}` });
    await expectInViewport(page, confirm, 'The confirm button');

    // Click 3 confirms. The server asks for the password; still nothing approved.
    await click(confirm);
    const stepUp = page.getByRole('dialog', { name: 'Confirm your password to continue' });
    await expect(stepUp).toBeVisible();
    expect(fixture.calls, 'one request, refused for want of a recent sign-in').toHaveLength(1);
    expect(fixture.approved, 'no refund approved before the password').toHaveLength(0);

    // The password is the admin's own, from the e2e fixture config. The target counts the
    // password as one step: entered and submitted with Enter, not a fourth click.
    const passwordInput = stepUp.getByLabel('Password');
    await expectInViewport(page, passwordInput, 'The password input');
    await expectInViewport(page, stepUp.getByRole('button', { name: 'Confirm' }), 'The submit');
    await passwordInput.fill(TEST_USERS.SITE_ADMIN.password);
    await page.keyboard.press('Enter');

    await expect(page.getByText(`Refunded ${REFUND_AMOUNT} to the payer's card.`)).toBeVisible();
    await expect(block.getByText('Nothing is waiting for your approval.')).toBeVisible();

    expect(fixture.approved, 'exactly one approval went out').toHaveLength(1);
    expect(fixture.approved, 'the approval is the approve payload').toEqual([APPROVE_BODY]);
    expect(fixture.calls, 'the refusal and its replay both ask to approve this refund').toEqual([
      APPROVE_BODY,
      APPROVE_BODY,
    ]);
    expect(fixture.replayUsedStepUpToken, 'the replay carries the password sign-in token').toBe(
      true
    );

    expect(fixture.functionCalls, 'only the approve function, refused then replayed').toEqual([
      'POST stripe-approve-refund',
      'POST stripe-approve-refund',
    ]);
    expect(fixture.writes, 'approving writes nothing from the browser').toEqual([]);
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
    expect(fixture.functionCalls, 'no edge function is called at all').toEqual([]);
    expect(fixture.writes, 'no write').toEqual([]);
  });
});
