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
/** The show statuses the armband read policy lets an exhibitor see. */
const PUBLIC_SHOW_STATUSES = new Set(['published', 'upcoming', 'in_progress', 'completed']);
/** The request count must hold still this long before it is asserted on. */
const QUIET_MS = 15_000;

test.describe.configure({ timeout: 240_000 });

function savedIds(page: Page, tableName: string): Promise<string[]> {
  return page.evaluate(
    name =>
      new Promise<string[]>(resolve => {
        const open = indexedDB.open('myK9_Replication');
        open.onerror = () => resolve([]);
        open.onsuccess = () => {
          const db = open.result;
          if (!db.objectStoreNames.contains('replicated_tables')) {
            db.close();
            resolve([]);
            return;
          }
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

interface SavedArmband {
  showId: string;
  dogId: string;
  armbandNumber: string;
}

/** The armband assignments on the device, read from each row's stored data. */
function savedArmbands(page: Page): Promise<SavedArmband[]> {
  return page.evaluate(
    () =>
      new Promise<SavedArmband[]>(resolve => {
        const open = indexedDB.open('myK9_Replication');
        open.onerror = () => resolve([]);
        open.onsuccess = () => {
          const db = open.result;
          if (!db.objectStoreNames.contains('replicated_tables')) {
            db.close();
            resolve([]);
            return;
          }
          const rows = db
            .transaction('replicated_tables')
            .objectStore('replicated_tables')
            .getAll();
          rows.onsuccess = () => {
            db.close();
            const out: SavedArmband[] = [];
            for (const row of rows.result as Array<{
              tableName?: string;
              data?: Record<string, unknown>;
            }>) {
              if (row.tableName !== 'armbands' || !row.data) continue;
              const showId = row.data.showId ?? row.data.show_id;
              const dogId = row.data.dogId ?? row.data.dog_id;
              const number = row.data.armbandNumber ?? row.data.armband_number;
              if (showId && dogId && number != null) {
                out.push({
                  showId: String(showId),
                  dogId: String(dogId),
                  armbandNumber: String(number),
                });
              }
            }
            resolve(out);
          };
          rows.onerror = () => {
            db.close();
            resolve([]);
          };
        };
      })
  );
}

test('My Entries keeps armband requests low and the own armbands survive a cold offline reload', async ({
  page,
  context,
}) => {
  let armbandGets = 0;
  // The assignments the account's own entries say exist, read from the entries view rather than
  // from the armband requests under test, so a show or dog the armband sync drops cannot hide.
  const expectedAssignments = new Map<string, { showId: string; dogId: string; armband: string }>();

  // Counted on the request, so a GET aborted before its response headers still counts.
  page.on('request', request => {
    if (request.method() === 'GET' && /\/rest\/v1\/armbands(\?|$)/.test(request.url())) {
      armbandGets += 1;
    }
  });

  page.on('response', async response => {
    if (response.request().method() !== 'GET') return;
    if (!/\/rest\/v1\/view_authenticated_entry_results(\?|$)/.test(response.url())) return;
    try {
      const rows = (await response.json()) as Array<Record<string, unknown>>;
      for (const row of rows) {
        // Only what the armband policy lets this account read: a live entry in a live, public show.
        const show = row.show as { deleted_at?: unknown; status?: unknown } | null | undefined;
        if (
          row.deleted_at == null &&
          show != null &&
          show.deleted_at == null &&
          PUBLIC_SHOW_STATUSES.has(String(show.status)) &&
          typeof row.dog_id === 'string' &&
          typeof row.show_id === 'string' &&
          row.armband != null &&
          String(row.armband) !== ''
        ) {
          expectedAssignments.set(`${row.show_id}:${row.dog_id}`, {
            showId: row.show_id,
            dogId: row.dog_id,
            armband: String(row.armband),
          });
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

  const expected = [...expectedAssignments.values()];
  expect(
    expected.length,
    "the demo exhibitor's entries should name at least one assigned armband"
  ).toBeGreaterThan(0);
  const missing = (saved: SavedArmband[]) =>
    expected.filter(
      want =>
        !saved.some(
          have =>
            have.showId === want.showId &&
            have.dogId === want.dogId &&
            have.armbandNumber === want.armband
        )
    );
  expect(missing(await savedArmbands(page))).toEqual([]);

  const interceptedCount = await goOffline(context);
  await reportOffline(context);
  await page.reload({ waitUntil: 'domcontentloaded' });

  await expect(countStatus).toBeVisible({ timeout: 30_000 });
  expect(missing(await savedArmbands(page))).toEqual([]);
  expect(interceptedCount()).toBeGreaterThan(0);
});
