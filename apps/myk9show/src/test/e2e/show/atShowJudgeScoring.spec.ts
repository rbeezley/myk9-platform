import { expect, test, type Page } from '@playwright/test';
import { signInAsJudge } from '../uat/shared/auth';
import { installBrowserDiagnostics } from '../shared/browserDiagnostics';
import {
  cleanupDisposableEntry,
  isIsolatedTarget,
  seedDisposableEntry,
  type DisposableEntry,
} from '../helpers/isolatedFixtures';
import {
  installSharedStagingWriteGuard,
  type GuardedRingsideRpcCall,
} from '../helpers/sharedStagingWriteGuard';
import { fillEveryAreaTime } from '../helpers/scoresheetTimes';

/**
 * Suite category: feature-audit.
 *
 * Regression guard for the at-show judge write-authorization path (PR #886).
 * A judge-role account is NOT admitted by the `entries` UPDATE RLS policy
 * (managers only), so ringside writes are routed through the SECURITY DEFINER
 * `ringside_update_entry` RPC, which authorizes class-assigned judges. Before
 * that fix a judge's score silently failed on sync.
 *
 * This proves the routing: signed in as the seeded e2e-judge (assigned to the
 * Heartland demo show's classes), a submitted score must (a) go out as a
 * `rpc/ringside_update_entry` call carrying the score in `p_fields`, not a
 * direct `entries` PATCH, and (b) land in the offline replica. The RPC is
 * intercepted so verification never mutates the shared Supabase project.
 *
 * Fixture: Heartland Scent Work Classic demo seed (judge_assignments seeded for
 * these classes). If the seed is rebuilt, update the IDs together.
 *
 * This spec runs against two targets. On shared staging (the scheduled judge
 * replay) the ringside RPC is INTERCEPTED, so verification never mutates the
 * real project. Against the isolated Supabase target (Playwright Regression)
 * the same call is OBSERVED and forwarded — the guard decides by host, not by
 * a per-spec flag, because the flag it used to need defaulted to off and left
 * every assertion here blind (MYK9-270).
 *
 * Isolated-stack writes are real, so each test scores its OWN disposable entry
 * (minted in beforeEach, deleted in afterEach, copied from seeded entry ...052).
 * Reruns need no reseed and parallel browser projects never share a row
 * (MYK9-1487).
 *
 * `strictRpcWrites` is on because this spec is part of the scheduled judge
 * replay (`pnpm test:e2e:audit:judge`), and that run reports that shared staging
 * received no writes. A permissive guard in ONE included spec would make the
 * claim false for the whole run, so every spec in the replay enforces it.
 */

const SHOW_ID = 'dededede-0000-0000-0000-000000000010';
const CLASS_ID = 'dec1a55e-0000-0000-0000-000000000032';
// Seeded entry. On shared staging (scheduled judge replay) the tests use it as is,
// because the ringside RPC is intercepted and nothing is written. On an isolated
// stack it is only the TEMPLATE for a disposable entry minted per test.
const ENTRY_ID = 'dededede-0000-0000-0000-000000000052';
const CLASS_PATH = `/at-show/${SHOW_ID}/class/${CLASS_ID}`;
// A lean-seed class with NO judge assignment and a real entry in it
// (seed-demo.sql section 4, MYK9-515's full-class fixture on Trial 4). This was
// a MYK9-109 load entry until MYK9-558 made that fixture opt-in; the scheduled
// judge replay runs on a plain reseed, so it must not depend on it.
// seedDemoStagingConsumersContract.test.ts pins both ids to the seed.
const UNASSIGNED_CLASS_ID = 'dec1a55e-0000-0000-0000-000000000045';
const UNASSIGNED_ENTRY_ID = 'dededede-0000-0000-0000-000000000069';
const UNASSIGNED_SCORE_PATH = `/at-show/${SHOW_ID}/class/${UNASSIGNED_CLASS_ID}/score/${UNASSIGNED_ENTRY_ID}`;
// Mirrors @myk9/replication constants (packages/replication/src/constants.ts,
// core/DatabaseManager.ts).
const REPLICATION_DB_NAME = 'myK9_Replication';
const REPLICATED_TABLES_STORE = 'replicated_tables';
const PENDING_MUTATIONS_STORE = 'pending_mutations';

test.describe('At-show judge scoring authorization', () => {
  let seed: DisposableEntry | null = null;
  let entryId = ENTRY_ID;
  let scorePath = scorePathFor(entryId);

  test.beforeEach(async () => {
    seed = null;
    if (isIsolatedTarget()) {
      seed = await seedDisposableEntry({
        showId: SHOW_ID,
        classId: CLASS_ID,
        templateEntryId: ENTRY_ID,
        label: 'Judge Scoring',
      });
    }
    entryId = seed?.entryId ?? ENTRY_ID;
    scorePath = scorePathFor(entryId);
  });

  test.afterEach(async () => {
    const current = seed;
    seed = null;
    if (current) await cleanupDisposableEntry(current);
  });

  // MYK9-1114: attaches console/network/toast text on failure (traces are not uploaded).
  installBrowserDiagnostics(test);

  test('routes a judge score through ringside_update_entry and persists it', async ({ page }) => {
    const rpcCalls: GuardedRingsideRpcCall[] = [];
    await installSharedStagingWriteGuard(page, {
      ringsideRpcCalls: rpcCalls,
      strictRpcWrites: true,
    });

    await signInAsJudge(page, scorePath);
    await expect(page).toHaveURL(new RegExp(escapeRegExp(scorePath)));
    // The scoresheet engine only mounts for a role with canScore — reaching the
    // Save button proves the judge passed the structural canScore gate.
    await expect(page.getByRole('button', { name: /^Save$/ })).toBeVisible({ timeout: 20_000 });
    await expect.poll(() => readEntryReplica(page, entryId)).not.toBeNull();

    // Refresh proves the authenticated session and the direct-route replica
    // hydration survive a browser restart before any score is entered.
    await page.reload();
    await expect(page).toHaveURL(new RegExp(escapeRegExp(scorePath)));
    await expect(page.getByRole('button', { name: /^Save$/ })).toBeVisible({ timeout: 20_000 });
    await expect.poll(() => readEntryReplica(page, entryId)).not.toBeNull();

    await expect(page.getByRole('button', { name: /^Save$/ })).toBeDisabled();
    await fillEveryAreaTime(page);
    await page.getByTestId('result-Q').click();
    await page.getByRole('button', { name: /^Save$/ }).click();
    await page.getByRole('button', { name: /Confirm & Submit/i }).evaluate(button => {
      (button as HTMLElement).click();
      (button as HTMLElement).click();
    });

    await expect(page).toHaveURL(new RegExp(escapeRegExp(CLASS_PATH)), { timeout: 15_000 });

    // (a) The score went out through the authorization RPC, carrying the score
    // in p_fields — NOT a direct entries PATCH (which RLS would reject for a judge).
    await expect
      .poll(
        () =>
          rpcCalls.some(
            call =>
              call.p_entry_id === entryId &&
              call.p_fields?.result_status === 'qualified' &&
              call.p_fields?.is_scored === true
          ),
        { timeout: 20_000 }
      )
      .toBe(true);
    await expect
      .poll(
        () =>
          rpcCalls.filter(call => call.p_entry_id === entryId && call.p_fields?.is_scored === true)
            .length,
        { timeout: 5_000 }
      )
      .toBe(1);

    // (b) The score persisted to the offline replica (offline-first write).
    await expect
      .poll(() => readEntryReplica(page, entryId), { timeout: 10_000 })
      .toMatchObject({
        data: expect.objectContaining({ result_status: 'qualified', is_scored: true }),
      });
  });

  test('blocks an assigned judge from scoring an unassigned class before any write', async ({
    page,
  }) => {
    const rpcCalls: GuardedRingsideRpcCall[] = [];
    await installSharedStagingWriteGuard(page, {
      ringsideRpcCalls: rpcCalls,
      strictRpcWrites: true,
    });

    await signInAsJudge(page, UNASSIGNED_SCORE_PATH);
    await expect(page).toHaveURL(new RegExp(escapeRegExp(UNASSIGNED_SCORE_PATH)));
    await expect(page.getByText("You're not assigned to judge this class")).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByRole('button', { name: /^Save$/ })).toHaveCount(0);
    expect(rpcCalls.filter(call => call.p_entry_id === UNASSIGNED_ENTRY_ID)).toEqual([]);

    // Positive control. An empty `rpcCalls` is only evidence of a BLOCK if the
    // guard was awake — and against the isolated target it was not: it recorded
    // ringside writes only on the shared-staging host, so this assertion could
    // never fail (MYK9-270). Scoring the class this judge
    // IS assigned to must now produce a recorded call on the same page and the
    // same collector. Empty-then-non-empty is what makes the emptiness above
    // mean something.
    await page.goto(scorePath);
    await expect(page.getByRole('button', { name: /^Save$/ })).toBeVisible({ timeout: 20_000 });
    await fillEveryAreaTime(page);
    await page.getByTestId('result-Q').click();
    await page.getByRole('button', { name: /^Save$/ }).click();
    await page.getByRole('button', { name: /Confirm & Submit/i }).click();

    await expect
      .poll(() => rpcCalls.some(call => call.p_entry_id === entryId), { timeout: 20_000 })
      .toBe(true);
    expect(rpcCalls.filter(call => call.p_entry_id === UNASSIGNED_ENTRY_ID)).toEqual([]);
  });

  test('records an explicit absence without exposing a qualified result', async ({ page }) => {
    const rpcCalls: GuardedRingsideRpcCall[] = [];
    await installSharedStagingWriteGuard(page, {
      ringsideRpcCalls: rpcCalls,
      strictRpcWrites: true,
    });

    await signInAsJudge(page, scorePath);
    await expect(page.getByRole('button', { name: /^Save$/ })).toBeVisible({ timeout: 20_000 });
    await page.getByTestId('result-ABS').click();
    await page.getByRole('button', { name: /^Save$/ }).click();
    await page.getByRole('button', { name: /Confirm & Submit/i }).click();

    await expect(page).toHaveURL(new RegExp(escapeRegExp(CLASS_PATH)), { timeout: 15_000 });
    // The judge may record an absence, but unreleased class results remain
    // hidden until the authorized results-release path marks them visible.
    await expect(page.getByText('Class complete')).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Class podium' })).toHaveCount(0);
    await expect
      .poll(
        () =>
          rpcCalls.filter(call => call.p_entry_id === entryId && call.p_fields?.is_scored === true),
        { timeout: 20_000 }
      )
      .toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            p_fields: expect.objectContaining({ result_status: 'absent', is_scored: true }),
          }),
        ])
      );
  });

  test('returns to the list with the saved score, and Correct reopens that dog (MYK9-2012)', async ({
    page,
  }) => {
    const rpcCalls: GuardedRingsideRpcCall[] = [];
    await installSharedStagingWriteGuard(page, {
      ringsideRpcCalls: rpcCalls,
      strictRpcWrites: true,
    });

    await signInAsJudge(page, scorePath);
    await expect(page.getByRole('button', { name: /^Save$/ })).toBeVisible({ timeout: 20_000 });
    await fillEveryAreaTime(page);
    await page.getByTestId('result-Q').click();
    await page.getByRole('button', { name: /^Save$/ }).click();
    await page.getByRole('button', { name: /Confirm & Submit/i }).click();
    await expect(page).toHaveURL(new RegExp(escapeRegExp(CLASS_PATH)), { timeout: 15_000 });

    // No Saved screen and no next-dog suggestion: the judge is on the list with one line.
    const savedLine = page.getByTestId('saved-score-line');
    await expect(savedLine).toContainText('Saved:');
    await expect(savedLine).toContainText('Qualified');
    await expect(page.getByText('Or jump straight to whoever is at the gate:')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Back to Entries' })).toHaveCount(0);

    await savedLine.getByRole('button', { name: 'Correct' }).click();
    await expect(page).toHaveURL(new RegExp(escapeRegExp(scorePath)));
    await expect(page.getByRole('button', { name: /^Save$/ })).toBeVisible({ timeout: 20_000 });

    await page.getByTestId('result-NQ').click();
    await page.getByRole('button', { name: 'Incorrect Call' }).click();
    await page.getByRole('button', { name: /^Save$/ }).click();
    await page.getByRole('button', { name: /Confirm & Submit/i }).click();
    await expect(page).toHaveURL(new RegExp(escapeRegExp(CLASS_PATH)), { timeout: 15_000 });

    await expect
      .poll(
        () =>
          rpcCalls.filter(call => call.p_entry_id === entryId && call.p_fields?.is_scored === true),
        { timeout: 20_000 }
      )
      .toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            p_fields: expect.objectContaining({ result_status: 'qualified' }),
          }),
          expect.objectContaining({
            p_fields: expect.objectContaining({ result_status: 'nq' }),
          }),
        ])
      );
  });

  test('keeps a judge score durable offline and drains it exactly once after reconnect', async ({
    page,
    context,
  }) => {
    const rpcCalls: GuardedRingsideRpcCall[] = [];
    await installSharedStagingWriteGuard(page, {
      ringsideRpcCalls: rpcCalls,
      strictRpcWrites: true,
    });

    await signInAsJudge(page, scorePath);
    await expect(page.getByRole('button', { name: /^Save$/ })).toBeVisible({ timeout: 20_000 });

    await context.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event('offline')));

    await page.getByTestId('result-NQ').click();
    await page.getByRole('button', { name: 'Incorrect Call' }).click();
    await page.getByRole('button', { name: /^Save$/ }).click();
    await page.getByRole('button', { name: /Confirm & Submit/i }).click();

    await expect(page).toHaveURL(new RegExp(escapeRegExp(CLASS_PATH)), { timeout: 15_000 });
    await expect.poll(() => readPendingMutationCount(page), { timeout: 10_000 }).toBeGreaterThan(0);
    await expect
      .poll(() => readEntryReplica(page, entryId), { timeout: 10_000 })
      .toMatchObject({
        syncStatus: 'pending',
        isDirty: true,
        data: expect.objectContaining({ result_status: 'nq', is_scored: true }),
      });
    await expect
      .poll(() => readPendingMutation(page, entryId, true), { timeout: 10_000 })
      .toMatchObject({
        tableName: 'entries',
        operation: 'UPDATE',
        rowId: entryId,
        rpc: { name: 'ringside_update_entry' },
      });

    // Vite's development server intentionally disables the PWA shell, so a
    // hard reload cannot be completed while disconnected. Restore connectivity
    // first, then reload: the queued score must survive the restart and flush
    // through the same guarded RPC path.
    await expect.poll(() => readPendingMutationCount(page), { timeout: 10_000 }).toBeGreaterThan(0);

    // MYK9-740: going online fires the upload runner's drain before the reload
    // below can start. In run 36057233283 that drain's request left the page
    // 18ms into the reload: the browser abandoned it, but the server had already
    // committed it, and the post-reload replay was counted on top (3 calls for
    // one score). That race is the harness's, not the scenario's — this test
    // claims the queued score survives a restart — so hold every ringside write
    // the OLD document makes, unanswered. The reload cancels it before it
    // reaches the guard or the server. Once the reloaded document commits
    // (`framenavigated`), writes pass through to the guard, so every call
    // counted below is post-restart. What a lost response does in the field is
    // covered where it can be made deterministic:
    // supabase/tests/myk9_740_ringside_replay_idempotent_test.sql.
    let restarted = false;
    page.on('framenavigated', frame => {
      if (frame === page.mainFrame()) restarted = true;
    });
    await page.route('**/rest/v1/rpc/ringside_update_entry', async route => {
      if (restarted) {
        await route.fallback();
        return;
      }
      // Never answered: the reload abandons it.
      await new Promise<void>(() => {});
    });

    await context.setOffline(false);
    await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(true);
    await page.reload();
    await expect(page).toHaveURL(new RegExp(escapeRegExp(CLASS_PATH)));
    await page.evaluate(() => {
      window.dispatchEvent(new Event('online'));
      document.dispatchEvent(new Event('visibilitychange'));
    });

    await expect
      .poll(
        () =>
          rpcCalls.filter(call => call.p_entry_id === entryId && call.p_fields?.is_scored === true)
            .length,
        { timeout: 20_000 }
      )
      .toBe(1);
    await expect
      .poll(() => readPendingMutation(page, entryId, true), { timeout: 20_000 })
      .toBeNull();
  });
  test('lets the judge pull a dog without turning it into a score', async ({ page }) => {
    const rpcCalls: GuardedRingsideRpcCall[] = [];
    await installSharedStagingWriteGuard(page, {
      ringsideRpcCalls: rpcCalls,
      strictRpcWrites: true,
    });

    await signInAsJudge(page, CLASS_PATH);
    await expect(page.getByText('Change Status')).toHaveCount(0);
    // Isolated: pull this test's own dog. Shared staging: the RPC is intercepted.
    const checkIn = seed
      ? page.locator(`[data-testid="check-in-button"][aria-label$=" for ${seed.callName}"]`)
      : page.getByTestId('check-in-button').first();
    await checkIn.click();
    const statusDialog = page.getByRole('dialog', { name: 'Change Status' });
    await expect(statusDialog).toBeVisible();
    await statusDialog.getByRole('button', { name: 'Pulled' }).click();
    // Pull asks once before it writes (MYK9-1749).
    const confirmPull = page.getByRole('alertdialog', { name: /^Pull .* from .*\?$/ });
    await expect(confirmPull).toBeVisible();
    await confirmPull.getByRole('button', { name: 'Pull', exact: true }).click();

    await expect
      .poll(() => rpcCalls.some(call => call.p_fields?.check_in_status === 'pulled'), {
        timeout: 20_000,
      })
      .toBe(true);
    expect(rpcCalls.some(call => call.p_fields?.is_scored === true)).toBe(false);
  });
});

function scorePathFor(entryId: string) {
  return `/at-show/${SHOW_ID}/class/${CLASS_ID}/score/${entryId}`;
}

async function readEntryReplica(page: Page, entryId: string) {
  return page.evaluate(
    ({ dbName, storeName, entryId }) =>
      new Promise<{
        syncStatus?: string;
        isDirty?: boolean;
        data?: Record<string, unknown>;
      } | null>(resolve => {
        const openReq = indexedDB.open(dbName);
        openReq.onerror = () => resolve(null);
        openReq.onsuccess = () => {
          const db = openReq.result;
          if (!db.objectStoreNames.contains(storeName)) {
            db.close();
            resolve(null);
            return;
          }
          const getReq = db
            .transaction(storeName, 'readonly')
            .objectStore(storeName)
            .get(['entries', entryId]);
          getReq.onsuccess = () => {
            const row = getReq.result as
              | {
                  syncStatus?: string;
                  isDirty?: boolean;
                  data?: Record<string, unknown>;
                }
              | undefined;
            db.close();
            resolve(
              row ? { syncStatus: row.syncStatus, isDirty: row.isDirty, data: row.data } : null
            );
          };
          getReq.onerror = () => {
            db.close();
            resolve(null);
          };
        };
      }),
    { dbName: REPLICATION_DB_NAME, storeName: REPLICATED_TABLES_STORE, entryId }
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

async function readPendingMutation(page: Page, entryId: string, scoredOnly = false) {
  return page.evaluate(
    ({ dbName, storeName, entryId, scoredOnly }) =>
      new Promise<Record<string, unknown> | null>(resolve => {
        const openReq = indexedDB.open(dbName);
        openReq.onerror = () => resolve(null);
        openReq.onsuccess = () => {
          const db = openReq.result;
          if (!db.objectStoreNames.contains(storeName)) {
            db.close();
            resolve(null);
            return;
          }
          const getAllReq = db.transaction(storeName, 'readonly').objectStore(storeName).getAll();
          getAllReq.onsuccess = () => {
            const rows = getAllReq.result as Array<Record<string, unknown>>;
            db.close();
            resolve(
              rows.find(row => {
                if (row.rowId !== entryId) return false;
                if (!scoredOnly) return true;
                const rpc = row.rpc as { fields?: Record<string, unknown> } | undefined;
                return rpc?.fields?.is_scored === true;
              }) ?? null
            );
          };
          getAllReq.onerror = () => {
            db.close();
            resolve(null);
          };
        };
      }),
    {
      dbName: REPLICATION_DB_NAME,
      storeName: PENDING_MUTATIONS_STORE,
      entryId,
      scoredOnly,
    }
  );
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
