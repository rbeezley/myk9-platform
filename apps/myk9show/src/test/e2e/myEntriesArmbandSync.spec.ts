import { test, expect, type Page } from '@playwright/test';
import { signInAsExhibitor } from './helpers/testUsers';
import { goOffline, reportOffline } from './helpers/offlineBackend';

/**
 * MYK9-3219 (verifier gap of MYK9-3206). The unit tests mock the table adapters, so they cannot see
 * what a real `/exhibitor/entries` load sends or what a cold offline reload still holds. This spec
 * does both against the real app:
 *
 * 1. Armband GET requests (a cold sync also sends one HEAD count, which is not a download) stay at
 *    or under three: the replication pass, the account read's backfill and the offline save's
 *    refresh. Production sent five before MYK9-3206.
 * 2. The armband rows the server returned for the exhibitor's OWN dogs are on the device afterwards
 *    and survive a cold offline reload with the backend unreachable. The expected ids come from the
 *    network responses captured online, so "some armband row exists" can never stand in for "the
 *    exhibitor's own assignments are saved".
 */
const MAX_ARMBAND_GET_REQUESTS = 3;
/** The request count must hold still this long before it is asserted on. */
const QUIET_MS = 8_000;

test.describe.configure({ timeout: 240_000 });

function savedIds(page: Page, tableName: string): Promise<string[]> {
  return page.evaluate(
    name =>
      new Promise<string[]>(resolve => {
        const open = indexedDB.open('myK9_Replication');
        open.onerror = () => resolve([]);
        open.onsuccess = () => {
          const db = open.result;
          const rows = db
            .transaction('replicated_tables')
            .objectStore('replicated_tables')
            .getAll();
          rows.onsuccess = () => {
            db.close();
            resolve(
              (rows.result as Array<{ tableName?: string; id?: unknown }>)
                .filter(row => row.tableName === name)
                .map(row => String(row.id))
            );
          };
          rows.onerror = () => {
            db.close();
            resolve([]);
          };
        };
      }),
    tableName
  );
}

test('My Entries keeps armband requests low and the own armbands survive a cold offline reload', async ({
  page,
  context,
}) => {
  let armbandGets = 0;
  const armbandRows: Array<{ id: string; dog_id: string | null; is_available: boolean | null }> =
    [];
  const ownDogIds = new Set<string>();

  page.on('response', async response => {
    const request = response.request();
    if (request.method() !== 'GET') return;
    const url = response.url();
    const isArmbands = /\/rest\/v1\/armbands(\?|$)/.test(url);
    const isOwnEntries = /\/rest\/v1\/view_authenticated_entry_results(\?|$)/.test(url);
    if (!isArmbands && !isOwnEntries) return;
    if (isArmbands) armbandGets += 1;
    try {
      const rows = (await response.json()) as Array<Record<string, unknown>>;
      for (const row of rows) {
        if (isArmbands) {
          armbandRows.push({
            id: String(row.id),
            dog_id: typeof row.dog_id === 'string' ? row.dog_id : null,
            is_available: typeof row.is_available === 'boolean' ? row.is_available : null,
          });
        } else if (typeof row.dog_id === 'string') {
          ownDogIds.add(row.dog_id);
        }
      }
    } catch {
      // A body that cannot be read (an aborted request) adds no rows; the count above still holds.
    }
  });

  await signInAsExhibitor(page, '/exhibitor/entries');
  await page.waitForURL('**/exhibitor/entries', { timeout: 30_000 });
  const countStatus = page.getByRole('status').filter({ hasText: /class entr/i });
  await expect(countStatus).toBeVisible({ timeout: 45_000 });
  const onlineEntries = Number(/^(\d+) class entr/.exec(await countStatus.innerText())?.[1]);
  expect(onlineEntries).toBeGreaterThan(0);

  // The offline save runs in the background: wait until the entries it saves reach what the page
  // shows, then until the armband requests stop arriving (the save's refresh is its last request).
  await expect
    .poll(async () => (await savedIds(page, 'entries')).length, {
      timeout: 120_000,
      intervals: [3_000],
    })
    .toBeGreaterThanOrEqual(onlineEntries);
  let lastCount = -1;
  let stableSince = Date.now();
  await expect
    .poll(
      () => {
        if (armbandGets !== lastCount) {
          lastCount = armbandGets;
          stableSince = Date.now();
        }
        return Date.now() - stableSince;
      },
      { timeout: 90_000, intervals: [1_000] }
    )
    .toBeGreaterThanOrEqual(QUIET_MS);

  expect(armbandGets).toBeGreaterThan(0);
  expect(armbandGets).toBeLessThanOrEqual(MAX_ARMBAND_GET_REQUESTS);

  const ownArmbandIds = [
    ...new Set(
      armbandRows
        .filter(row => row.is_available === false && row.dog_id && ownDogIds.has(row.dog_id))
        .map(row => row.id)
    ),
  ];
  expect(
    ownArmbandIds.length,
    "the demo exhibitor's dogs should hold at least one assigned armband"
  ).toBeGreaterThan(0);
  expect(await savedIds(page, 'armbands')).toEqual(expect.arrayContaining(ownArmbandIds));

  const interceptedCount = await goOffline(context);
  await reportOffline(context);
  await page.reload({ waitUntil: 'domcontentloaded' });

  await expect(countStatus).toBeVisible({ timeout: 30_000 });
  expect(await savedIds(page, 'armbands')).toEqual(expect.arrayContaining(ownArmbandIds));
  expect(interceptedCount()).toBeGreaterThan(0);
});
