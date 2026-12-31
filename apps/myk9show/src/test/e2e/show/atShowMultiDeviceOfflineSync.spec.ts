import { expect, test, type Page } from '@playwright/test';
import { signInAsSecretary } from '../uat/shared/auth';
import {
  cleanupDisposableEntry,
  seedDisposableEntry,
  type DisposableEntry,
} from '../helpers/isolatedFixtures';
import {
  installSharedStagingWriteGuard,
  isIsolatedSupabaseTarget,
  type GuardedRingsideRpcCall,
} from '../helpers/sharedStagingWriteGuard';
import { fillEveryAreaTime } from '../helpers/scoresheetTimes';

/**
 * Suite category: feature-audit.
 *
 * Multi-device offline conflict (MYK9-42, MYK9-1487). Two independent devices
 * (two Playwright browser contexts, each with its own IndexedDB replica and
 * session) score the *same* entry while offline, then reconnect one after the
 * other. This is the multi-device case the offline-first design exists for.
 *
 * What this proves, end to end against an isolated stack:
 *   1. Device A reconnects first and its write lands on the server.
 *   2. Device B reconnects second. Its queued write carries a stale OCC token,
 *      so the server genuinely rejects it (40001) and the app parks the row as
 *      a conflict instead of overwriting A's score. B's user sees the
 *      "<dog> was scored two ways" notice (ReplicationSyncProvider, entryConflictCopy).
 *   3. B's user resolves it with "Keep the saved score". B's queue drains to 0 and both
 *      devices hold the same final result (A's).
 *
 * The write guard (`installSharedStagingWriteGuard`) still protects shared
 * staging, but on an isolated host (127.0.0.1) it records and FORWARDS
 * `ringside_update_entry` (`isObservableIsolatedRingsideWrite`), so the
 * conflict here is the server's own, not a simulated one. The unit-level merge
 * rules stay in packages/replication/src/conflict/*.
 *
 * Fixture: each test mints its own disposable dog + entry in Container Novice A
 * (copied from seeded entry ...051, which is never touched) and deletes it
 * afterwards, so reruns need no reseed and parallel browser projects never share
 * a row. It skips unless the target is an isolated host: on shared staging the
 * write guard answers both devices with synthetic success, so B never receives
 * the server's OCC rejection, and fixtures must never be inserted there.
 */

const SHOW_ID = 'dededede-0000-0000-0000-000000000010';
const CLASS_ID = 'dec1a55e-0000-0000-0000-000000000031';
const TEMPLATE_ENTRY_ID = 'dededede-0000-0000-0000-000000000051';
const CLASS_PATH = `/at-show/${SHOW_ID}/class/${CLASS_ID}`;
const REPLICATION_DB_NAME = 'myK9_Replication';
const PENDING_MUTATIONS_STORE = 'pending_mutations';

// A score-against-score conflict names the dog and says it was scored two ways (MYK9-2010).
const CONFLICT_TITLE = /was scored two ways/;

test.describe('At-show multi-device offline conflict', () => {
  let seed: DisposableEntry | null = null;

  test.beforeEach(async () => {
    // Skipped (not seeded) on shared staging: seeding asserts an isolated target too.
    if (!isIsolatedSupabaseTarget(process.env.VITE_SUPABASE_URL)) return;
    seed = await seedDisposableEntry({
      showId: SHOW_ID,
      classId: CLASS_ID,
      templateEntryId: TEMPLATE_ENTRY_ID,
      label: 'Multi Device',
    });
  });

  test.afterEach(async () => {
    const current = seed;
    seed = null;
    if (current) await cleanupDisposableEntry(current);
  });

  test('second device to reconnect gets a conflict notice, and Keep the saved score settles both devices on the first score', async ({
    browser,
  }) => {
    test.skip(
      !isIsolatedSupabaseTarget(process.env.VITE_SUPABASE_URL),
      'needs an isolated host: the shared-staging write guard returns synthetic success, so no real OCC conflict'
    );
    test.setTimeout(180_000);
    if (!seed) throw new Error('disposable entry was not seeded');
    const entryId = seed.entryId;
    const scorePath = `/at-show/${SHOW_ID}/class/${CLASS_ID}/score/${entryId}`;
    const contextA = await browser.newContext();
    const contextB = await browser.newContext();
    const deviceA = await contextA.newPage();
    const deviceB = await contextB.newPage();

    try {
      const rpcCallsA: GuardedRingsideRpcCall[] = [];
      const rpcCallsB: GuardedRingsideRpcCall[] = [];
      await installSharedStagingWriteGuard(deviceA, { ringsideRpcCalls: rpcCallsA });
      await installSharedStagingWriteGuard(deviceB, { ringsideRpcCalls: rpcCallsB });

      await signInAsSecretary(deviceA, scorePath);
      await signInAsSecretary(deviceB, scorePath);
      for (const device of [deviceA, deviceB]) {
        await expect(device.getByRole('button', { name: /^Save$/ })).toBeVisible({
          timeout: 20_000,
        });
      }

      await contextA.setOffline(true);
      await contextB.setOffline(true);
      await deviceA.evaluate(() => window.dispatchEvent(new Event('offline')));
      await deviceB.evaluate(() => window.dispatchEvent(new Event('offline')));

      // Deliberately different scores from the two devices.
      await scoreOffline(deviceA, 'Q');
      await scoreOffline(deviceB, 'NQ');
      await expect
        .poll(() => readPendingMutationCount(deviceA), { timeout: 10_000 })
        .toBeGreaterThan(0);
      await expect
        .poll(() => readPendingMutationCount(deviceB), { timeout: 10_000 })
        .toBeGreaterThan(0);

      // Device A reconnects alone: its write lands, nothing to conflict with.
      await contextA.setOffline(false);
      await deviceA.evaluate(() => window.dispatchEvent(new Event('online')));
      await expect.poll(() => readPendingMutationCount(deviceA), { timeout: 30_000 }).toBe(0);
      expect(
        rpcCallsA.some(
          call => call.p_entry_id === entryId && call.p_fields?.result_status === 'qualified'
        )
      ).toBe(true);
      await expect(deviceA.getByText(CONFLICT_TITLE)).toHaveCount(0);

      // Device B reconnects second: its stale-token write is rejected by the
      // server and the app asks its user instead of overwriting A.
      await contextB.setOffline(false);
      await deviceB.evaluate(() => window.dispatchEvent(new Event('online')));
      await expect(deviceB.getByText(CONFLICT_TITLE)).toBeVisible({ timeout: 30_000 });
      expect(rpcCallsB.some(call => call.p_entry_id === entryId)).toBe(true);
      // Parked, not dropped: B's queue still holds its writes until the user chooses.
      expect(await readPendingMutationCount(deviceB)).toBeGreaterThan(0);

      // MYK9-3621: the labels carry whole scores, so both buttons must wrap inside a narrow phone,
      // including after a rotation and a touch (sonner then expands the notice).
      const desktop = deviceB.viewportSize()!;
      await deviceB.setViewportSize({ width: 320, height: 640 });
      await deviceB.getByText(CONFLICT_TITLE).hover();
      for (const name of [/^Keep my score/, /^Keep the saved score/]) {
        const button = deviceB.getByRole('button', { name });
        // Polled: the notice re-lays itself out after the resize.
        await expect
          .poll(async () => {
            const box = await button.boundingBox();
            return (
              box !== null &&
              box.x >= 0 &&
              box.x + box.width <= 320 &&
              box.y >= 0 &&
              box.y + box.height <= 640 &&
              box.height >= 44
            );
          })
          .toBe(true);
      }
      await deviceB.screenshot({ path: test.info().outputPath('conflict-320.png') });
      await deviceB.setViewportSize(desktop);

      await deviceB.getByRole('button', { name: /^Keep the saved score/ }).click();
      await expect(deviceB.getByText(CONFLICT_TITLE)).toHaveCount(0);
      await expect.poll(() => readPendingMutationCount(deviceB), { timeout: 30_000 }).toBe(0);
      await expect.poll(() => readPendingMutationCount(deviceA), { timeout: 10_000 }).toBe(0);

      // Both replicas now agree on A's score.
      await expect
        .poll(() => readEntryResult(deviceB, entryId), { timeout: 20_000 })
        .toBe('qualified');
      expect(await readEntryResult(deviceA, entryId)).toBe('qualified');
    } finally {
      await contextA.close();
      await contextB.close();
    }
  });
});

async function scoreOffline(device: Page, result: 'Q' | 'NQ') {
  if (result === 'Q') await fillEveryAreaTime(device);
  await device.getByTestId(`result-${result}`).click();
  if (result === 'NQ') await device.getByRole('button', { name: 'Incorrect Call' }).click();
  await device.getByRole('button', { name: /^Save$/ }).click();
  await device.getByRole('button', { name: /Confirm & Submit/i }).click();
  await expect(device).toHaveURL(new RegExp(escapeRegExp(CLASS_PATH)), { timeout: 15_000 });
}

async function readEntryResult(page: Page, entryId: string) {
  return page.evaluate(
    ({ dbName, entryId }) =>
      new Promise<string | null>(resolve => {
        const openReq = indexedDB.open(dbName);
        openReq.onerror = () => resolve(null);
        openReq.onsuccess = () => {
          const db = openReq.result;
          if (!db.objectStoreNames.contains('replicated_tables')) {
            db.close();
            resolve(null);
            return;
          }
          const getReq = db
            .transaction('replicated_tables', 'readonly')
            .objectStore('replicated_tables')
            .get(['entries', entryId]);
          getReq.onsuccess = () => {
            db.close();
            const data = getReq.result?.data as { result_status?: string | null } | undefined;
            resolve(data?.result_status ?? null);
          };
          getReq.onerror = () => {
            db.close();
            resolve(null);
          };
        };
      }),
    { dbName: REPLICATION_DB_NAME, entryId }
  );
}

async function readPendingMutationCount(page: Page) {
  return page.evaluate(
    ({ dbName, storeName }) =>
      new Promise<number>(resolve => {
        const openReq = indexedDB.open(dbName);
        openReq.onerror = () => resolve(0);
        openReq.onsuccess = () => {
          const db = openReq.result;
          if (!db.objectStoreNames.contains(storeName)) {
            db.close();
            resolve(0);
            return;
          }
          const countReq = db.transaction(storeName, 'readonly').objectStore(storeName).count();
          countReq.onsuccess = () => {
            db.close();
            resolve(countReq.result);
          };
          countReq.onerror = () => {
            db.close();
            resolve(0);
          };
        };
      }),
    { dbName: REPLICATION_DB_NAME, storeName: PENDING_MUTATIONS_STORE }
  );
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
