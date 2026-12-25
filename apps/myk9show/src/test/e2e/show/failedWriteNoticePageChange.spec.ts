import { expect, test, type Page } from '@playwright/test';
import { signInAsSecretary } from '../uat/shared/auth';
import { installSharedStagingWriteGuard } from '../helpers/sharedStagingWriteGuard';
import {
  REPLICATION_DB_NAME,
  isIsolatedTarget,
  readReplicationStoreCount,
} from '../helpers/isolatedFixtures';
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
 *      for good (HTTP 403, code 42501), so the entry writes never reach a database. Other
 *      traffic (telemetry and the like) is not controlled here and may reach the isolated database.
 *   3. Both writes fail. The refused SCORE goes to the Scores not sent list and its toast (a
 *      "1 score not sent" notice, which has no Discard), never a `sync-failed:` notice
 *      (withoutListedScores in ReplicationSyncProvider). The one `sync-failed:` notice is the
 *      check-in write: "We couldn't update this entry", with Try again and Discard.
 *   4. That notice stays through client-side page changes (in-app link, a button, browser Back),
 *      proven not to be a reload by a window marker that must survive every step.
 *   5. Discard closes it and removes only the check-in write: the refused score stays in the
 *      failed queue and on the Scores not sent page.
 *
 * Needs the demo seed and an isolated Supabase target: fixture sign-in is refused against the
 * shared project (MYK9-1454).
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

interface FailedWrite {
  id: string;
  isScore: boolean;
}

/** The failed writes on this device: each id, and whether it is the saved score. */
async function readFailedWrites(page: Page): Promise<FailedWrite[]> {
  return page.evaluate(
    dbName =>
      new Promise<FailedWrite[]>(resolve => {
        const open = indexedDB.open(dbName);
        open.onerror = () => resolve([]);
        open.onsuccess = () => {
          const db = open.result;
          if (!db.objectStoreNames.contains('failed_mutations')) {
            db.close();
            resolve([]);
            return;
          }
          const all = db
            .transaction('failed_mutations', 'readonly')
            .objectStore('failed_mutations')
            .getAll();
          all.onsuccess = () => {
            db.close();
            const rows = all.result as Array<{
              id: string;
              rpc?: { fields?: { is_scored?: boolean } };
            }>;
            resolve(
              rows.map(row => ({ id: row.id, isScore: row.rpc?.fields?.is_scored === true }))
            );
          };
          all.onerror = () => {
            db.close();
            resolve([]);
          };
        };
      }),
    REPLICATION_DB_NAME
  );
}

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
  await expect(page).toHaveURL(new RegExp(`${CLASS_PATH}/?$`), { timeout: 15_000 });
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

  await expectNotReloaded(page);
  await expect(scoreNotSentToast(page)).toHaveCount(1);

  // Only a choice closes it: Discard drops the notice's write, the check-in change, and nothing
  // else. The refused score stays queued as failed and stays listed on Scores not sent.
  const before = await readFailedWrites(page);
  const checkIns = before.filter(write => !write.isScore);
  const scores = before.filter(write => write.isScore);
  expect(checkIns).toHaveLength(1);
  expect(scores).toHaveLength(1);
  // The "1 score not sent" toast shares the stack and either one can be in front. Hovering the
  // front toast spreads the stack, so Discard is clickable in both orders.
  await page.locator('[data-sonner-toast][data-front="true"]').hover();
  await failedWriteNotice(page).getByRole('button', { name: 'Discard' }).click();
  await expect(failedWriteNotice(page)).toHaveCount(0);
  await expect
    .poll(() => readFailedWrites(page).then(writes => writes.map(write => write.id)), {
      timeout: 10_000,
    })
    .toEqual([scores[0]!.id]);
  await expectNotReloaded(page);
  await expect(page.getByRole('heading', { name: 'Scores not sent' })).toBeVisible();
  await expect(page.getByText('101 Ranger')).toBeVisible();
});
