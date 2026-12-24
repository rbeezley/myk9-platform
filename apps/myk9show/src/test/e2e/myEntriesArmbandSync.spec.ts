import { test, expect, type Page } from '@playwright/test';
import { signInAsExhibitor } from './helpers/testUsers';
import { openUpcomingShowRows, pastShowsToggle } from './helpers/myShowsRows';
import { goOffline, reportOffline } from './helpers/offlineBackend';
import { addUnreadableShows, UNREADABLE_SHOWS } from './helpers/unreadableShows';
import { SHOW_NOT_PUBLISHED_LABEL } from '../../lib/showNotPublished';
import {
  CLASS_DETAILS_UNAVAILABLE_LABEL,
  CLASS_NOT_PUBLISHED_LABEL,
} from '../../pages/MyEntriesPage/modules/myShowsCopy';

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
 * 3. The published show and class names visible online are still visible after the cold offline
 *    reload, rather than falling back to "Show not published yet", "Class not published yet" or
 *    "Class details unavailable" (MYK9-3280: production rendered the fallbacks while the dogs,
 *    entries and armbands all survived).
 * 4. The account also has entries in shows it can no longer read, as production's demo account
 *    does, and they do not cost the published shows their place on the device (MYK9-3357).
 */
const MAX_ARMBAND_GET_REQUESTS = 3;
/** The show statuses the armband read policy lets an exhibitor see. */
const PUBLIC_SHOW_STATUSES = new Set(['published', 'upcoming', 'in_progress', 'completed']);
/** The request count must hold still this long before it is asserted on. */
const QUIET_MS = 15_000;
/** What My Entries renders in place of a show or class name whose row is missing. */
const FALLBACK_NAMES = new Set([
  SHOW_NOT_PUBLISHED_LABEL,
  CLASS_NOT_PUBLISHED_LABEL,
  CLASS_DETAILS_UNAVAILABLE_LABEL,
]);

/** How many times each real show title and class name is on the page. */
interface VisibleNames {
  shows: Record<string, number>;
  classes: Record<string, number>;
}

/**
 * Past shows fold away by default, and whether they start open depends on the first groups the
 * list mounts with, which can differ between the online load and the offline reload. Open them
 * before every read so both reads cover the same sections.
 */
async function openPastShows(page: Page): Promise<void> {
  const trigger = pastShowsToggle(page);
  if ((await trigger.count()) === 0) return;
  if ((await trigger.first().getAttribute('aria-expanded')) !== 'true') {
    await trigger.first().click();
  }
}

/** A class as My Shows names it: a card's class row, an opened row's dog line, or a past result. */
const CLASS_ROW_SELECTOR =
  '.myk9-entries-class-name, [data-testid="my-show-dog-line-class"], [data-testid="past-result-class"]';

/** The show titles and class names My Entries shows, counted, without the missing-row fallbacks. */
async function visibleNames(page: Page): Promise<VisibleNames> {
  await openPastShows(page);
  await openUpcomingShowRows(page);
  const read = async (selector: string) => {
    const counts: Record<string, number> = {};
    for (const raw of await page.locator(selector).allInnerTexts()) {
      const name = raw.trim();
      if (name === '' || FALLBACK_NAMES.has(name)) continue;
      counts[name] = (counts[name] ?? 0) + 1;
    }
    return counts;
  };
  return {
    shows: await read('.myk9-entries-show-title'),
    // An opened upcoming row names each class in its dog's line (MYK9-3433 step 4b).
    classes: await read(CLASS_ROW_SELECTOR),
  };
}

/**
 * The online names the page now shows fewer times. Counted, not deduped: two dogs in one class
 * render the class name twice, and one of them falling back must not hide behind the other.
 */
function missingNames(
  online: VisibleNames,
  now: VisibleNames
): { shows: string[]; classes: string[] } {
  const lost = (before: Record<string, number>, after: Record<string, number>) =>
    Object.entries(before)
      .filter(([name, count]) => (after[name] ?? 0) < count)
      .map(([name, count]) => `${name} (${after[name] ?? 0} of ${count})`)
      .sort();
  return { shows: lost(online.shows, now.shows), classes: lost(online.classes, now.classes) };
}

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

  const unreadableReads = await addUnreadableShows(context);
  await signInAsExhibitor(page, '/exhibitor/entries');
  await page.waitForURL('**/exhibitor/entries', { timeout: 30_000 });
  // The show list, then every class row it renders (past and upcoming rows opened), counted.
  const showList = page.getByTestId('entries-filter-section');
  await expect(showList.locator('.myk9-entries-show-title').first()).toBeVisible({
    timeout: 45_000,
  });
  await openPastShows(page);
  await openUpcomingShowRows(page);
  const onlineEntries = await page.locator(CLASS_ROW_SELECTOR).count();
  expect(onlineEntries).toBeGreaterThan(0);
  expect(unreadableReads()).toBeGreaterThan(0);

  // The offline save runs in the background: wait until the entries it saves reach what the page
  // shows, then until the armband requests stop arriving (the save's refresh is its last request).
  await expect
    .poll(async () => (await savedIds(page, 'entries')).length, {
      timeout: 120_000,
      intervals: [3_000],
    })
    .toBeGreaterThanOrEqual(onlineEntries - UNREADABLE_SHOWS);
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

  // MYK9-3280: the names the exhibitor read online, taken once the offline save has finished.
  const onlineNames = await visibleNames(page);
  expect(
    Object.keys(onlineNames.shows).length,
    "the demo exhibitor's entries should name at least one published show"
  ).toBeGreaterThan(0);
  expect(
    Object.keys(onlineNames.classes).length,
    "the demo exhibitor's entries should name at least one published class"
  ).toBeGreaterThan(0);

  const interceptedCount = await goOffline(context);
  await reportOffline(context);
  await page.reload({ waitUntil: 'domcontentloaded' });

  await expect(showList.locator('.myk9-entries-show-title').first()).toBeVisible({
    timeout: 30_000,
  });
  expect(missing(await savedArmbands(page))).toEqual([]);
  // Polled: the device copy fills the show and class rows in after the count renders.
  await expect
    .poll(async () => missingNames(onlineNames, await visibleNames(page)), {
      message: 'published show and class names seen online should survive the offline reload',
      timeout: 30_000,
      intervals: [1_000],
    })
    .toEqual({ shows: [], classes: [] });
  expect(interceptedCount()).toBeGreaterThan(0);
});
