import { test, expect, type Page } from '@playwright/test';
import { signInAsExhibitor } from './helpers/testUsers';
import { goOffline, reportOffline } from './helpers/offlineBackend';

/**
 * MYK9-3206 / MYK9-3219. Opening My Entries must not repeat the account-wide armband sync once
 * per caller (the account read's backfill, the offline save, the replication pass, a realtime
 * refresh), and a cold offline reload afterwards must still hold the account's armbands.
 *
 * The unit tests mock the table adapters, so they cannot see the total a real page load makes;
 * this counts the real `armbands` GET requests (a cold sync also sends one HEAD count, which is not a
 * download). The ceiling allows the replication pass, the account read's backfill and one spare; the
 * offline save no longer adds its own, and production showed five requests before this change.
 */
const MAX_ARMBAND_REQUESTS_ON_LOAD = 3;

test.describe.configure({ timeout: 150_000 });

function savedRows(page: Page, tableName: string): Promise<number> {
  return page.evaluate(
    () =>
      new Promise<number>(resolve => {
        const open = indexedDB.open('myK9_Replication');
        open.onerror = () => resolve(0);
        open.onsuccess = () => {
          const rows = open.result
            .transaction('replicated_tables')
            .objectStore('replicated_tables')
            .getAll();
          rows.onsuccess = () => {
            open.result.close();
            resolve(
              rows.result.filter((row: { tableName?: string }) => row.tableName === tableName)
                .length
            );
          };
          rows.onerror = () => resolve(0);
        };
      })
  );
}

test('My Entries syncs armbands in one shared run, and a cold offline reload keeps them', async ({
  page,
  context,
}) => {
  let armbandRequests = 0;
  page.on('request', request => {
    if (request.method() === 'GET' && /\/rest\/v1\/armbands(\?|$)/.test(request.url()))
      armbandRequests += 1;
  });

  await signInAsExhibitor(page, '/exhibitor/entries');
  await page.waitForURL('**/exhibitor/entries', { timeout: 30_000 });
  await expect(page.getByRole('status').filter({ hasText: /class entr/i })).toBeVisible({
    timeout: 45_000,
  });

  // The offline save runs in the background after the read: wait for both the entries and the
  // armbands to land on the device before counting or cutting the backend off.
  await expect
    .poll(() => savedRows(page, 'entries'), { timeout: 120_000, intervals: [3_000] })
    .toBeGreaterThan(0);
  await expect
    .poll(() => savedRows(page, 'armbands'), { timeout: 60_000, intervals: [2_000] })
    .toBeGreaterThan(0);
  // Let every caller finish before counting, so a late straggler is not missed.
  await page.waitForTimeout(6_000);
  expect(armbandRequests).toBeGreaterThan(0);
  expect(armbandRequests).toBeLessThanOrEqual(MAX_ARMBAND_REQUESTS_ON_LOAD);

  const interceptedCount = await goOffline(context);
  await reportOffline(context);
  await page.reload({ waitUntil: 'domcontentloaded' });

  await expect(page.getByRole('status').filter({ hasText: /class entr/i })).toBeVisible({
    timeout: 90_000,
  });
  expect(await savedRows(page, 'armbands')).toBeGreaterThan(0);
  expect(interceptedCount()).toBeGreaterThan(0);
});
