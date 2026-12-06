import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { goOffline, reportOffline } from '../helpers/offlineBackend';
import {
  REPLICATION_DB_NAME,
  cleanupDisposableEntry,
  getIsolatedAdminClient,
  isIsolatedTarget,
  seedDisposableEntry,
  type DisposableEntry,
} from '../helpers/isolatedFixtures';
import { signInAsExhibitor } from '../helpers/testUsers';

/**
 * Suite category: regression (isolated only).
 *
 * MYK9-2832 (the verifier gap left by MYK9-2826, PR 4922): the exhibitor's Waiting queue on
 * At Show, in a real browser.
 *
 * An exhibitor's copy of an entry has its result masked until the class is posted, so a dog the
 * secretary recorded absent, excused or disqualified (no score) must still leave the queue.
 * The server's `is_finished` flag says "done" while the result stays hidden. A score reset on
 * this device (a visible `pending` result) must beat a stale flag and put the dog back at once.
 *
 *   1. Withheld finish, online: the open page drops the dog from Waiting.
 *   2. Withheld finish, offline: the same page and a cold reload with Supabase unreachable keep
 *      the dog out, read from the replica alone.
 *   3. Reset offline: the replica row reads `pending`, unscored, with the flag still true; the
 *      dog is back in Waiting after the reload, while another dog (scored) stays out.
 *
 * Step 3 stands in for the reset a staff device makes. The exhibitor account holds no staff role
 * and cannot edit a score, so the spec writes the reset result into this device's replica, the
 * row shape that write leaves, and reloads. The queue logic under test (replica row to queue
 * line) runs unchanged. The unit coverage is `runOrderStatusTable.test.ts`.
 *
 * Fixture: disposable dogs and entries in today's show-day class (MYK9-731), copied from the
 * demo exhibitor's Willow so exhibitor@ owns them (MYK9-2762). Deleted afterwards. Writes real
 * rows, so it skips unless the target is the isolated stack.
 */

const WILLOW_DOG_ID = 'dededede-0000-0000-0000-000000000041';
const WITHHELD_OUTCOMES = ['absent', 'excused', 'disqualified'] as const;
const PLACE = 'at-show-my-entry-place';

test.describe.configure({ mode: 'serial', timeout: 180_000 });
test.skip(!isIsolatedTarget(), 'writes real rows: isolated Supabase target only');

interface ShowDay {
  showId: string;
  classId: string;
  templateEntryId: string;
}

let showDay: ShowDay | null = null;
let seeds: DisposableEntry[] = [];
let runOrder = 120;

async function findShowDay(): Promise<ShowDay> {
  const client = getIsolatedAdminClient();
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(
    new Date()
  );
  const { data: cls, error } = await client
    .from('classes')
    .select('id, trials!inner(show_id, date)')
    .gte('id', 'dededede-0000-0000-0731-000000000000')
    .lt('id', 'dededede-0000-0000-0732-000000000000')
    .eq('trials.date', today)
    .is('deleted_at', null)
    .limit(1)
    .single();
  if (error || !cls) throw new Error(`No show-day fixture class today: ${error?.message}`);
  const { data: willow, error: entryError } = await client
    .from('entries')
    .select('id')
    .eq('class_id', cls.id)
    .eq('dog_id', WILLOW_DOG_ID)
    .is('deleted_at', null)
    .single();
  if (entryError || !willow) throw new Error(`No Willow entry today: ${entryError?.message}`);
  const trial = cls.trials as unknown as { show_id: string };
  return { showId: trial.show_id, classId: cls.id as string, templateEntryId: willow.id };
}

/** A checked-in, ordered dog in today's class, owned by the demo exhibitor. */
async function seedWaitingDog(label: string): Promise<DisposableEntry> {
  if (!showDay) throw new Error('fixture was not found');
  const seed = await seedDisposableEntry({
    showId: showDay.showId,
    classId: showDay.classId,
    templateEntryId: showDay.templateEntryId,
    label,
  });
  seeds.push(seed);
  await updateEntry(seed.entryId, { check_in_status: 'checked-in', run_order: runOrder++ });
  return seed;
}

async function updateEntry(entryId: string, fields: Record<string, unknown>) {
  const client = getIsolatedAdminClient();
  const { data: before, error: readError } = await client
    .from('entries')
    .select('version')
    .eq('id', entryId)
    .single();
  if (readError || !before) throw new Error(`Could not read entry: ${readError?.message}`);
  const { error } = await client
    .from('entries')
    .update({ ...fields, version: (before.version as number) + 1 })
    .eq('id', entryId);
  if (error) throw new Error(`Could not update entry: ${error.message}`);
}

test.beforeAll(async () => {
  showDay = await findShowDay();
});

test.beforeEach(() => {
  seeds = [];
});

test.afterEach(async () => {
  const current = seeds;
  seeds = [];
  for (const seed of current) await cleanupDisposableEntry(seed);
});

const ownRow = (page: Page, entry: DisposableEntry) =>
  page.getByTestId(`at-show-my-entry-${entry.entryId}`);

async function openAtShow(page: Page, entry: DisposableEntry) {
  if (!showDay) throw new Error('fixture was not found');
  await signInAsExhibitor(page, `/at-show/${showDay.showId}`);
  await expect(ownRow(page, entry)).toBeVisible({ timeout: 45_000 });
  // The offline reload admits the exhibitor from the replica, which needs the dog row too.
  await expect.poll(() => replicaHolds(page, 'dogs', entry.dogId), { timeout: 60_000 }).toBe(true);
}

/**
 * The exhibitor's copy catches up on a reload while online (it does not stream every change),
 * the way a phone does when the app is opened again at the ring.
 */
async function syncByReload(page: Page) {
  await page.reload({ waitUntil: 'domcontentloaded' });
}

/** True once this device's replica holds the row (the dogs sync a few seconds after the entries). */
function replicaHolds(page: Page, table: string, id: string): Promise<boolean> {
  return page.evaluate(
    ({ dbName, tableName, rowId }) =>
      new Promise<boolean>((resolve, reject) => {
        const open = indexedDB.open(dbName);
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const all = db.transaction('replicated_tables').objectStore('replicated_tables').getAll();
          all.onerror = () => reject(all.error);
          all.onsuccess = () => {
            db.close();
            const rows = all.result as Array<{ tableName?: string; id?: string }>;
            resolve(rows.some(r => r.tableName === tableName && r.id === rowId));
          };
        };
      }),
    { dbName: REPLICATION_DB_NAME, tableName: table, rowId: id }
  );
}

/**
 * Waits until this device's replica row says the dog is finished (it lands just after the page
 * does), with the result still withheld: no result status, and scored only for the scored dog.
 * Without the second half a visible terminal result could carry the dog out of Waiting and the
 * finished flag would never be exercised.
 */
async function expectReplicaFinished(
  page: Page,
  entry: DisposableEntry,
  expected: { scored: boolean } = { scored: false }
) {
  await expect
    .poll(
      () =>
        page.evaluate(
          ({ dbName, id }) =>
            new Promise<unknown>((resolve, reject) => {
              const open = indexedDB.open(dbName);
              open.onerror = () => reject(open.error);
              open.onsuccess = () => {
                const db = open.result;
                const all = db
                  .transaction('replicated_tables')
                  .objectStore('replicated_tables')
                  .getAll();
                all.onerror = () => reject(all.error);
                all.onsuccess = () => {
                  db.close();
                  const rows = all.result as Array<{
                    tableName?: string;
                    id?: string;
                    data?: Record<string, unknown>;
                  }>;
                  const data = rows.find(r => r.tableName === 'entries' && r.id === id)?.data;
                  resolve(
                    data && {
                      finished: data.is_finished,
                      result: data.result_status ?? data.resultStatus ?? null,
                      scored: data.is_scored === true,
                    }
                  );
                };
              };
            }),
          { dbName: REPLICATION_DB_NAME, id: entry.entryId }
        ),
      { timeout: 60_000 }
    )
    .toEqual({ finished: true, result: null, scored: expected.scored });
}

/** Backend unreachable and the page told so, across a reload; counts what it refused. */
async function cutOff(context: BrowserContext) {
  const refused = await goOffline(context);
  await reportOffline(context);
  return refused;
}

/** Rewrites this device's replica row of one entry, as a local score reset leaves it. */
async function resetReplicaRow(page: Page, entryId: string): Promise<boolean> {
  return page.evaluate(
    ({ dbName, id }) =>
      new Promise<boolean>((resolve, reject) => {
        const open = indexedDB.open(dbName);
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const store = db
            .transaction('replicated_tables', 'readwrite')
            .objectStore('replicated_tables');
          const all = store.getAll();
          all.onerror = () => reject(all.error);
          all.onsuccess = () => {
            const record = (all.result as Array<Record<string, unknown>>).find(
              r => r.tableName === 'entries' && r.id === id
            );
            const data = record?.data as Record<string, unknown> | undefined;
            if (!record || !data) {
              db.close();
              resolve(false);
              return;
            }
            data.result_status = 'pending';
            data.resultStatus = 'pending';
            data.is_scored = false;
            data.isScored = false;
            const put = store.put(record);
            put.onerror = () => reject(put.error);
            put.onsuccess = () => {
              db.close();
              resolve(true);
            };
          };
        };
      }),
    { dbName: REPLICATION_DB_NAME, id: entryId }
  );
}

for (const outcome of WITHHELD_OUTCOMES) {
  test(`a dog recorded ${outcome} with no score leaves Waiting, online and offline (MYK9-2832)`, async ({
    page,
    context,
  }) => {
    const dog = await seedWaitingDog(`Waiting ${outcome}`);
    await openAtShow(page, dog);
    await expect(ownRow(page, dog).getByTestId(PLACE)).toBeVisible();

    // Online: the secretary records the outcome. No score, no released result.
    await updateEntry(dog.entryId, { result_status: outcome, is_scored: false });
    await syncByReload(page);
    await expect(ownRow(page, dog).getByTestId(PLACE)).toHaveCount(0, { timeout: 60_000 });
    await expect(ownRow(page, dog)).toBeVisible();

    // Offline: a cold reload with Supabase unreachable reads the same answer from the replica.
    await expectReplicaFinished(page, dog);
    const refused = await cutOff(context);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(ownRow(page, dog)).toBeVisible({ timeout: 45_000 });
    await expect(ownRow(page, dog).getByTestId(PLACE)).toHaveCount(0);
    expect(refused(), 'the backend must really have been unreachable').toBeGreaterThan(0);
  });
}

test('a score reset offline puts the dog back in Waiting while another dog stays out (MYK9-2832)', async ({
  page,
  context,
}) => {
  const reset = await seedWaitingDog('Reset offline');
  const scored = await seedWaitingDog('Scored other');
  await openAtShow(page, reset);
  await expect(ownRow(page, reset).getByTestId(PLACE)).toBeVisible();

  // Both dogs finish while their result is withheld; the device syncs both as finished.
  await updateEntry(reset.entryId, { result_status: 'absent', is_scored: false });
  await updateEntry(scored.entryId, {
    result_status: 'qualified',
    is_scored: true,
    search_time_seconds: 61.23,
    check_in_status: 'completed',
  });
  await syncByReload(page);
  await expect(ownRow(page, reset).getByTestId(PLACE)).toHaveCount(0, { timeout: 60_000 });
  await expect(ownRow(page, scored)).toBeVisible();
  await expect(ownRow(page, scored).getByTestId(PLACE)).toHaveCount(0);

  await expectReplicaFinished(page, reset);
  await expectReplicaFinished(page, scored, { scored: true });

  // Offline, the score is reset on this device: pending and unscored, the old flag still true.
  const refused = await cutOff(context);
  expect(await resetReplicaRow(page, reset.entryId), 'replica row to reset').toBe(true);
  await page.reload({ waitUntil: 'domcontentloaded' });

  await expect(ownRow(page, reset)).toBeVisible({ timeout: 45_000 });
  await expect(ownRow(page, reset).getByTestId(PLACE)).toBeVisible();
  await expect(ownRow(page, scored)).toBeVisible();
  await expect(ownRow(page, scored).getByTestId(PLACE)).toHaveCount(0);
  expect(refused(), 'the backend must really have been unreachable').toBeGreaterThan(0);
});
