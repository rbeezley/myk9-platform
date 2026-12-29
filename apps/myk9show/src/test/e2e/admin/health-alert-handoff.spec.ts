import { expect, test, type Locator, type Page } from '@playwright/test';
import { signInAsAdmin } from '../helpers/testUsers';

/**
 * MYK9-3743: "Open system health" on a dashboard alert must land on that alert.
 * Before the fix it landed on the page, with the message 1,300 to 2,800 px down,
 * under a chart that loaded late. Real sign-in and route guard; the alert,
 * snapshot and chart reads are fixtures so the positions are repeatable.
 */
const SIZES = [
  { width: 375, height: 812 },
  { width: 820, height: 900 },
  { width: 1440, height: 900 },
] as const;

const json = (body: unknown) => ({
  status: 200,
  contentType: 'application/json',
  headers: { 'content-range': '0-0/1' },
  body: JSON.stringify(body),
});

const alertRow = (id: string, title: string, minutesAgo: number, severity = 'error') => ({
  id,
  created_at: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
  source: 'cron-stripe-reconcile',
  severity,
  title,
  detail: { mode: 'test', message: `Fixture detail for ${id}` },
  dedupe_key: `e2e-handoff-${id}`,
  resolved_at: null,
  resolved_by: null,
});

async function mockReads(page: Page, alerts: ReturnType<typeof alertRow>[]) {
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const checks = Array.from({ length: 13 }, (_, i) => ({
    key: `fixture_${i}`,
    label: `Fixture check ${i}`,
    status: 'ok',
    detail: 'agrees',
    verification: 'proven',
    checked_at: nowIso,
  }));
  await page.route('**/rest/v1/system_health_snapshots**', route =>
    route.fulfill(
      json([
        {
          id: 'e2e-handoff-snapshot',
          created_at: nowIso,
          source: 'daily-health-check',
          overall_status: 'ok',
          checks,
          run_duration_ms: 1500,
        },
      ])
    )
  );
  await page.route('**/rest/v1/operator_alerts**', route => route.fulfill(json(alerts)));
  // Staging's own tickets and requests sort by age and would push the fixtures down.
  await page.route('**/rest/v1/support_tickets**', route => route.fulfill(json([])));
  await page.route('**/rest/v1/role_requests**', route => route.fulfill(json([])));

  const dayStart = new Date(now - 12 * 3_600_000).toISOString();
  const day = nowIso.slice(0, 10);
  await page.route('**/rest/v1/rpc/get_presence_summary', route =>
    route.fulfill(
      json({ active_now: 4, days: [{ day, peak_users: 9, peak_at: nowIso }], shows: [] })
    )
  );
  await page.route('**/rest/v1/rpc/get_presence_day', route =>
    route.fulfill(
      json({
        day,
        today: day,
        day_start: dayStart,
        day_end: new Date(now + 12 * 3_600_000).toISOString(),
        first_recorded_at: dayStart,
        zeros_recorded_since: dayStart,
        last_count_at: nowIso,
        entry_opens_at: null,
        signed_out_since: dayStart,
        shows: [],
        points: Array.from({ length: 100 }, (_, i) => ({
          at: new Date(now - (100 - i) * 300_000).toISOString(),
          users: i % 9,
          signed_out: i % 3,
        })),
      })
    )
  );
}

/** Wholly on screen, or for a box taller than the screen, its top. */
async function expectOnScreen(target: Locator) {
  await expect(target).toBeFocused();
  await expect(target).toBeInViewport({ ratio: 0.9 });
}

async function followDashboardAlert(page: Page, title: string) {
  await page.goto('/admin/dashboard');
  const row = page
    .locator('div.bg-card')
    .filter({ hasText: title })
    .filter({ has: page.getByRole('link', { name: 'Open system health' }) })
    .last();
  await row.getByRole('link', { name: 'Open system health' }).click();
  await expect(page).toHaveURL(/\/admin\/health\?alert=/);
  // The chart has loaded, so nothing above the alert is still to arrive.
  await expect(page.getByRole('button', { name: 'Show as table' })).toBeAttached();
}

for (const viewport of SIZES) {
  test(`a dashboard alert opens on that alert at ${viewport.width}`, async ({ page }, testInfo) => {
    await page.setViewportSize(viewport);
    const grouped = 'Fixture repeated mismatch';
    await mockReads(page, [
      alertRow('single', 'Fixture Stripe mismatch', 5),
      alertRow('group-new', grouped, 10),
      alertRow('group-old', grouped, 600),
    ]);
    await signInAsAdmin(page);

    // The first thing to do (the oldest alert) is on the first screen, phones included.
    await page.goto('/admin/dashboard');
    const first = page.getByText(grouped).first();
    await expect(first).toBeVisible();
    await expect(first).toBeInViewport();
    await page.screenshot({ path: testInfo.outputPath(`dashboard-${viewport.width}.png`) });

    await followDashboardAlert(page, 'Fixture Stripe mismatch');
    const current = page.locator('#unresolved-alerts [aria-current="true"]');
    await expect(current).toContainText('Fixture Stripe mismatch');
    await expectOnScreen(current);
    await page.screenshot({ path: testInfo.outputPath(`single-${viewport.width}.png`) });

    await page.goBack();
    await expect(page).toHaveURL(/\/admin\/dashboard/);

    // The older occurrence, inside a group that starts collapsed.
    await page.goto('/admin/health?alert=group-old');
    await expect(current).toContainText('Fixture detail for group-old');
    await expectOnScreen(current);
    await page.screenshot({ path: testInfo.outputPath(`group-${viewport.width}.png`) });

    await page.goto('/admin/health?alert=no-longer-there');
    await expectOnScreen(page.getByRole('status').filter({ hasText: 'has already been cleared' }));

    await page.goto('/admin/dashboard');
    await page.getByRole('link', { name: /Open alerts/ }).click();
    await expectOnScreen(page.locator('#unresolved-alerts'));
  });
}
