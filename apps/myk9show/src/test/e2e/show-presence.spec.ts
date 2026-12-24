/**
 * Show presence — live-Realtime browser E2E (plan §8).
 *
 * OPT-IN / LOCAL-ONLY. This is the real-Realtime smoke; the deterministic,
 * CI-safe verification lives in
 * src/test/features/show-presence/showPresence.twoClient.test.tsx.
 *
 * To run:
 *   1. Start the dev server with the flag on (Playwright's webServer block does
 *      this automatically when VITE_SHOW_PRESENCE=true is in the env):
 *        VITE_SHOW_PRESENCE=true RUN_PRESENCE_E2E=1 npx playwright test \
 *          src/test/e2e/show-presence.spec.ts --project=chromium
 *
 * It is skipped by default because it needs the flag enabled, the canonical
 * secretary/exhibitor accounts, and a live Supabase Realtime connection (timing-
 * flaky, not available in the CI E2E job).
 *
 * Access model under test (MYK9-3442): the channel is private and admits only staff of the show.
 * Staff see each other; an exhibitor does not appear to staff. One test, so the exclusion is only
 * judged on a roster that has already shown another staff member arrive.
 */

import { test, expect, type Browser, type Page } from '@playwright/test';
import { TEST_USERS, type TestUser } from './helpers/testUsers';

const RUN = process.env.RUN_PRESENCE_E2E === '1';

// Heartland Scent Work Classic, which the demo secretary manages.
const SHOW_PATH = '/shows/dededede-0000-0000-0000-000000000010';

// The stack renders only when someone other than the viewer is present.
const STACK = '[data-presence]';

async function signIn(page: Page, user: TestUser) {
  await page.goto('/sign-in', { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('credential-input')).toBeVisible({ timeout: 15000 });
  // Credential and password fields render together from the start (MYK9-853).
  await page.getByTestId('credential-input').fill(user.email);
  await expect(page.getByTestId('password-input')).toBeVisible({ timeout: 15000 });
  await page.getByTestId('password-input').fill(user.password);
  await page.getByTestId('sign-in-button').click();
  await page.waitForURL(url => !url.pathname.includes('/sign-in'), { timeout: 15000 });
}

async function openShow(browser: Browser, user: TestUser) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signIn(page, user);
  await page.goto(SHOW_PATH, { waitUntil: 'domcontentloaded' });
  return { context, page };
}

test.describe('Show presence — live Realtime', () => {
  // Three contexts × (sign-in + navigation + ~Realtime convergence) overflows the
  // 30s default. Give the live socket room.
  test.describe.configure({ timeout: 120_000 });

  test('staff see each other and an exhibitor is left out', async ({ browser }) => {
    test.skip(!RUN, 'Opt-in: VITE_SHOW_PRESENCE=true + RUN_PRESENCE_E2E=1.');
    const opened = await Promise.all(
      [TEST_USERS.SECRETARY, TEST_USERS.SITE_ADMIN, TEST_USERS.DEMO_EXHIBITOR].map(user =>
        openShow(browser, user)
      )
    );
    const [secretary, , exhibitor] = opened;
    try {
      // The secretary's header leaves their own badge out (MYK9-3428), so this is the admin
      // alone: the positive control for the exclusion below.
      const roster = secretary!.page.locator(STACK);
      await expect(roster).toHaveAttribute('aria-label', '1 person here', { timeout: 20000 });
      await secretary!.page.waitForTimeout(8000);
      await expect(roster).toHaveAttribute('aria-label', '1 person here');
      await expect(exhibitor!.page.locator(STACK)).toHaveCount(0);
    } finally {
      await Promise.all(opened.map(o => o.context.close()));
    }
  });
});
