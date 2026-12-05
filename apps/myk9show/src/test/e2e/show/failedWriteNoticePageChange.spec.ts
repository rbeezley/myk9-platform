import { expect, test, type Page } from '@playwright/test';
import { signInAsSecretary } from '../uat/shared/auth';
import { installSharedStagingWriteGuard } from '../helpers/sharedStagingWriteGuard';
import { isIsolatedTarget, readReplicationStoreCount } from '../helpers/isolatedFixtures';
import { fillEveryAreaTime } from '../helpers/scoresheetTimes';

/**
 * Suite category: regression.
 *
 * MYK9-2747 (follow-up to MYK9-2702, PR #4757). A failed-write notice (toast id `sync-failed:`,
 * no timer) waits for Try again or Discard, so a page change must not close it. The unit test for
 * AppToaster pins the sweep in jsdom; this walk proves it in a real browser with the real
 * replication queue:
 *
 *   1. A score is saved while offline, so its writes queue (the score and a check-in change, all
 *      through ringside_update_entry).
 *   2. The device reconnects and this spec's own route refuses every ringside_update_entry call
 *      for good (HTTP 403, code 42501), so nothing is sent to the database; the shared-staging
 *      write guard answers or blocks every other write.
 *   3. Both writes fail. The refused SCORE goes to the Scores not sent list and its toast (a
 *      "1 score not sent" notice, which has no Discard), never a `sync-failed:` notice
 *      (withoutListedScores in ReplicationSyncProvider). The one `sync-failed:` notice is the
 *      check-in write: "We couldn't update this entry", with Try again and Discard.
 *   4. That notice stays through client-side page changes (in-app link, a button, browser Back),
 *      proven not to be a reload by a window marker that must survive every step.
 *   5. Discard closes it.
 *
 * Needs the demo seed and an isolated Supabase target: fixture sign-in is refused against the
 * shared project (MYK9-1454). The demo class's entry is only read, never written.
 */

const SHOW_ID = 'dededede-0000-0000-0000-000000000010';
const CLASS_ID = 'dec1a55e-0000-0000-0000-000000000032';
const ENTRY_ID = 'dededede-0000-0000-0000-000000000053';
const SHOW_PATH = `/at-show/${SHOW_ID}`;
const CLASS_PATH = `${SHOW_PATH}/class/${CLASS_ID}`;
const SCORES_NOT_SENT_PATH = `${SHOW_PATH}/scores-not-sent`;
const SCORE_PATH = `${CLASS_PATH}/score/${ENTRY_ID}`;
/** Longer than AppToaster's grace for feedback raised during a navigation (1500 ms). */
const PAST_NAVIGATION_GRACE_MS = 2_000;

/** The one failed-write notice the app raises for the refused check-in change. */
function failedWriteNotice(page: Page) {
  return page
    .locator('[data-sonner-toast]')
    .filter({ hasText: /We couldn't update this entry/ })
    .filter({ hasText: /Discard/ });
}

/** The ringside notice for the refused score; it has no Discard and is not a sync-failed notice. */
function scoreNotSentToast(page: Page) {
  return page.locator('[data-sonner-toast]').filter({ hasText: /1 score not sent/ });
}

const MARKER = `no-reload-${Date.now()}`;

/** A reload or full navigation replaces the window, so the marker would be gone. */
async function expectNotReloaded(page: Page) {
  expect(await page.evaluate(() => (window as unknown as { __noReload?: string }).__noReload)).toBe(
    MARKER
  );
}

/** Waits out the page change, then checks the page did not reload and the notice is still up. */
async function expectNoticeStays(page: Page, path: string) {
  await expect(page).toHaveURL(new RegExp(`${path}/?$`));
  await page.waitForTimeout(PAST_NAVIGATION_GRACE_MS);
  await expectNotReloaded(page);
  await expect(failedWriteNotice(page)).toHaveCount(1);
  await expect(failedWriteNotice(page).getByRole('button', { name: /^Try again/ })).toBeVisible();
  await expect(failedWriteNotice(page).getByRole('button', { name: 'Discard' })).toBeVisible();
}

test.skip(!isIsolatedTarget(), 'needs the demo seed: isolated Supabase target only');

test('a failed-write notice stays across page changes until Discard', async ({ page, context }) => {
  test.setTimeout(120_000);
  let refused = 0;
  await installSharedStagingWriteGuard(page);
  // Registered after the guard, so it answers first: the write is refused for good, locally.
  await page.route('**/rest/v1/rpc/ringside_update_entry', async route => {
    if (route.request().method() !== 'POST') return route.fallback();
    refused += 1;
    return route.fulfill({
      status: 403,
      contentType: 'application/json',
      body: JSON.stringify({ code: '42501', message: 'permission denied for function' }),
    });
  });
  await signInAsSecretary(page, SCORE_PATH);
  await expect(page.getByRole('button', { name: /^Save$/ })).toBeVisible({ timeout: 30_000 });

  // Offline: the score queues instead of being sent.
  await context.setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await fillEveryAreaTime(page);
  await page.getByTestId('result-Q').click();
  const save = page.getByRole('button', { name: /^Save$/ });
  await expect(save).toBeEnabled();
  await save.evaluate(button => (button as HTMLButtonElement).click());
  const confirm = page.getByRole('button', { name: /Confirm & Submit/i });
  await expect(confirm).toBeEnabled();
  await confirm.evaluate(button => (button as HTMLButtonElement).click());
  await expect(page).toHaveURL(new RegExp(CLASS_PATH), { timeout: 15_000 });
  await expect
    .poll(() => readReplicationStoreCount(page, 'pending_mutations'), { timeout: 10_000 })
    .toBeGreaterThan(0);
  await expect(failedWriteNotice(page)).toHaveCount(0);

  // Back online: the server refuses the queued write for good and the notice appears.
  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(failedWriteNotice(page)).toHaveCount(1, { timeout: 60_000 });
  expect(refused).toBeGreaterThan(0);
  await expect(scoreNotSentToast(page)).toHaveCount(1);
  await expect
    .poll(() => readReplicationStoreCount(page, 'failed_mutations'), { timeout: 10_000 })
    .toBeGreaterThan(0);

  // In-app navigation only: a reload would rebuild the app, not exercise the page-change sweep.
  await page.waitForTimeout(PAST_NAVIGATION_GRACE_MS);
  await page.evaluate(marker => {
    (window as unknown as { __noReload?: string }).__noReload = marker;
  }, MARKER);
  await expectNotReloaded(page);
  await expect(failedWriteNotice(page)).toHaveCount(1);
  await page.getByRole('link', { name: /Not sent yet/ }).click();
  await expectNoticeStays(page, SCORES_NOT_SENT_PATH);
  // The back button's label comes from the trip the person arrived by; check it before relying on it.
  const backToClasses = page.getByRole('button', { name: 'Classes' });
  await expect(backToClasses).toBeVisible();
  await backToClasses.click();
  await expectNoticeStays(page, SHOW_PATH);
  // The browser's Back button is a client-side page change too (a different navigation type).
  await page.goBack();
  await expectNoticeStays(page, SCORES_NOT_SENT_PATH);

  // The ringside "1 score not sent" toast stacks in front and covers Discard; close it first.
  await expectNotReloaded(page);
  await expect(scoreNotSentToast(page)).toHaveCount(1);
  await scoreNotSentToast(page).getByRole('button', { name: 'Close toast' }).click();
  await expect(scoreNotSentToast(page)).toHaveCount(0);

  // Only a choice closes it: Discard drops the notice's failed write and the notice with it. A
  // failed check-in is kept separately, so compare counts rather than expecting none.
  const failedBefore = await readReplicationStoreCount(page, 'failed_mutations');
  await failedWriteNotice(page).getByRole('button', { name: 'Discard' }).click();
  await expect(failedWriteNotice(page)).toHaveCount(0);
  await expect
    .poll(() => readReplicationStoreCount(page, 'failed_mutations'), { timeout: 10_000 })
    .toBeLessThan(failedBefore);
});
