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
 * Staff see each other; an exhibitor neither appears to staff nor sees anyone. The second staff
 * account is the site admin, who is staff of every show.
 */

import { test, expect, type Browser, type Page } from '@playwright/test';
import { TEST_USERS, type TestUser } from './helpers/testUsers';

const RUN = process.env.RUN_PRESENCE_E2E === '1';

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

async function openFirstShow(page: Page): Promise<string> {
  await page.goto('/shows', { waitUntil: 'domcontentloaded' });
  // On a wide window the Shows list sits beside Find Shows and orders shows per viewer (the
  // viewer's own first), so both users pick the first Find Shows card, never a list row.
  const findShows = page.getByRole('region', { name: 'Find Shows' });
  const scope = (await findShows.count()) > 0 ? findShows : page;
  await scope.locator('a[href^="/shows/"]').first().click();
  await page.waitForURL(/\/shows\/[^/]+$/, { timeout: 15000 });
  return page.url();
}

test.describe('Show presence — live Realtime', () => {
  // Two contexts × (sign-in + navigation + ~Realtime convergence) overflows the
  // 30s default. Give the live socket room.
  test.describe.configure({ timeout: 120_000 });

  async function openTogether(browser: Browser, other: TestUser) {
    const ctxSec = await browser.newContext();
    const ctxOther = await browser.newContext();
    const sec = await ctxSec.newPage();
    const second = await ctxOther.newPage();

    // Parallel sign-ins to cut wall-time.
    await Promise.all([signIn(sec, TEST_USERS.SECRETARY), signIn(second, other)]);

    const showUrl = await openFirstShow(sec);
    await second.goto(showUrl, { waitUntil: 'domcontentloaded' });
    const close = () => Promise.all([ctxSec.close(), ctxOther.close()]);
    return { sec, second, close };
  }

  test('staff see that other staff are on the show', async ({ browser }) => {
    test.skip(!RUN, 'Opt-in: VITE_SHOW_PRESENCE=true + RUN_PRESENCE_E2E=1.');
    const { sec, close } = await openTogether(browser, TEST_USERS.SITE_ADMIN);
    try {
      // Which avatar is whom is covered by showPresence.twoClient.test.tsx.
      await expect(sec.locator(STACK)).toBeVisible({ timeout: 20000 });
    } finally {
      await close();
    }
  });

  test('an exhibitor neither appears to staff nor sees anyone', async ({ browser }) => {
    test.skip(!RUN, 'Opt-in: VITE_SHOW_PRESENCE=true + RUN_PRESENCE_E2E=1.');
    const { sec, second, close } = await openTogether(browser, TEST_USERS.DEMO_EXHIBITOR);
    try {
      await sec.waitForTimeout(8000);
      await expect(sec.locator(STACK)).toHaveCount(0);
      await expect(second.locator(STACK)).toHaveCount(0);
    } finally {
      await close();
    }
  });
});
