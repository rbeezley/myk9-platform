/**
 * Entry-rush fixture: seed, verify and clean up (MYK9-3024).
 *
 *   pnpm exec tsx scripts/entry-rush-fixture.ts seed 400
 *   pnpm exec tsx scripts/entry-rush-fixture.ts cleanup
 *   pnpm exec tsx scripts/entry-rush-fixture.ts verify-clean
 *   pnpm exec tsx scripts/entry-rush-fixture.ts reconcile <ledger.json>...
 *   pnpm exec tsx scripts/entry-rush-fixture.ts teardown
 *
 * Target (see assertRushTargetAgrees in loadEntryRush.ts):
 *   local:  LOAD_TEST_PROJECT_REF=local  LOAD_TEST_SUPABASE_URL=http://127.0.0.1:<port>
 *           SUPABASE_DB_URL on loopback
 *   hosted: LOAD_TEST_PROJECT_REF=<ref>  LOAD_TEST_CLOUD_APPROVED=true
 *           LOAD_TEST_APPROVED_PROJECT_REFS=<ref>
 *           SUPABASE_DB_URL exactly postgresql://postgres.<ref>@<pinned pooler>:<5432|6543>/postgres
 *   both:   SUPABASE_DB_PASSWORD, SUPABASE_SERVICE_ROLE_KEY (passwordless URL, never printed)
 *   RUSH_EXHIBITOR_PASSWORD   (one shared test password; never printed)
 * Stripe: only `teardown` reads a key (STRIPE_TEST_SECRET_KEY, sk_test_ only, never printed), and
 * only to read the rush show's Checkout Sessions and expire any still open. Nothing is refunded.
 */
import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  RUSH_CLEANUP_STATEMENTS,
  RUSH_COUNT_SQL,
  assertRushTargetAgrees,
  rushPsqlEnv,
  type RushPsqlConnection,
  isRushEmail,
  rushPaymentHistory,
  RUSH_PAYMENT_HISTORY_SQL,
  RUSH_MAX_EXHIBITORS,
  parseRushCounts,
  planRushFixture,
  rushLeftovers,
  type RushExhibitorPlan,
} from '../src/test/load/loadEntryRush';
import {
  RUSH_LEDGER_SQL,
  RUSH_RECONCILE_SQL,
  compareRushLedger,
  parseRushLedger,
  parseRushReconcile,
  rushLedgerFingerprint,
  rushReconcileViolations,
  type RushLedgerEntry,
  type RushReconcileReport,
} from '../src/test/load/loadEntryRushReconcile';
import {
  RUSH_SESSION_IDS_SQL,
  RUSH_TRIGGER_STATE_SQL,
  assertStripeTestKey,
  parseRushSessionIds,
  rushPaidTeardownScript,
  rushSessionAction,
  rushTeardownPreflightScript,
  rushTriggerProblems,
  type RushSessionReadout,
} from '../src/test/load/loadEntryRushTeardown';

const execFileAsync = promisify(execFile);
/** Pinned CA for hosted connections (same file the backup restore scripts verify against). */
const CA_FILE = fileURLToPath(
  new URL('../../../scripts/backup/supabase-prod-ca-2021.crt', import.meta.url)
);
const CONCURRENCY = 8;

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing ${name} for the entry-rush fixture.`);
  return value;
}

function guardTarget(): { ref: string; connection: RushPsqlConnection } {
  const ref = requireEnv('LOAD_TEST_PROJECT_REF');
  const connection = assertRushTargetAgrees({
    projectRef: ref,
    dbUrl: requireEnv('SUPABASE_DB_URL'),
    supabaseUrlOverride: process.env.LOAD_TEST_SUPABASE_URL,
    cloudApproved: process.env.LOAD_TEST_CLOUD_APPROVED === 'true',
    approvedRefs: (process.env.LOAD_TEST_APPROVED_PROJECT_REFS ?? '')
      .split(',')
      .map(value => value.trim())
      .filter(Boolean),
    deniedRefs: (process.env.LOAD_TEST_DENIED_PROJECT_REFS ?? '')
      .split(',')
      .map(value => value.trim())
      .filter(Boolean),
  });
  return { ref, connection };
}

async function runPsql(connection: RushPsqlConnection, args: readonly string[]): Promise<string> {
  // The URL is never passed to psql: explicit parts only (see assertRushTargetAgrees).
  const result = await execFileAsync('psql', ['-X', '-v', 'ON_ERROR_STOP=1', ...args], {
    env: rushPsqlEnv(connection, requireEnv('SUPABASE_DB_PASSWORD'), process.env, CA_FILE),
    maxBuffer: 5_000_000,
  });
  return result.stdout.trim();
}

/** Read-only call that proves the service-role key works against this project before anything changes. */
async function preflightAdmin(client: SupabaseClient): Promise<void> {
  const probe = await client.auth.admin.listUsers({ page: 1, perPage: 1 });
  if (probe.error) {
    throw new Error(
      `Admin API preflight failed (stale or wrong service-role key?): ${probe.error.message}`
    );
  }
}

function adminClient(connection: RushPsqlConnection): SupabaseClient {
  return createClient(connection.supabaseUrl, requireEnv('SUPABASE_SERVICE_ROLE_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false },
    db: { retry: false },
  });
}

async function inBatches<T>(items: readonly T[], work: (item: T) => Promise<void>): Promise<void> {
  for (let start = 0; start < items.length; start += CONCURRENCY) {
    await Promise.all(items.slice(start, start + CONCURRENCY).map(work));
  }
}

function must<T>(result: { data: T | null; error: { message: string } | null }, what: string): T {
  if (result.error || result.data === null) {
    throw new Error(`${what} failed: ${result.error?.message ?? 'no data'}`);
  }
  return result.data;
}

async function createExhibitor(
  client: SupabaseClient,
  plan: RushExhibitorPlan,
  password: string
): Promise<void> {
  const created = await client.auth.admin.createUser({
    email: plan.email,
    password,
    email_confirm: true,
    user_metadata: { first_name: plan.firstName, last_name: plan.lastName },
  });
  if (created.error || !created.data.user) {
    throw new Error(`createUser ${plan.email} failed: ${created.error?.message ?? 'no user'}`);
  }
  const authUserId = created.data.user.id;

  // The handle_new_user trigger creates the people row and exhibitor profile.
  const person = must(
    await client.from('people').select('id').eq('auth_user_id', authUserId).single(),
    `people lookup ${plan.email}`
  );
  must(
    await client
      .from('people')
      .update({
        first_name: plan.firstName,
        last_name: plan.lastName,
        street_address: '100 Rush Test Lane',
        city: 'Tulsa',
        state: 'OK',
        zip_code: '74101',
      })
      .eq('id', person.id)
      .select('id')
      .single(),
    `people update ${plan.email}`
  );
  must(
    await client
      .from('exhibitor_profiles')
      .update({ onboarding_completed_at: new Date().toISOString() })
      .eq('auth_user_id', authUserId)
      .select('id')
      .single(),
    `profile onboarding ${plan.email}`
  );
  must(
    await client
      .from('dogs')
      .insert(
        plan.dogs.map((dog, index) => ({
          id: dog.id,
          name: dog.name,
          call_name: dog.callName,
          breed: 'Mixed Breed',
          sex: (plan.number + index) % 2 === 0 ? 'female' : 'male',
          date_of_birth: '2021-06-01',
          color: 'Black and White',
          status: 'active',
          owner_id: person.id,
          version: 1,
        }))
      )
      .select('id'),
    `dogs ${plan.email}`
  );
  must(
    await client
      .from('dog_registrations')
      .insert(
        plan.dogs.map(dog => ({
          dog_id: dog.id,
          organization: 'AKC (American Kennel Club)',
          registration_number: dog.registrationNumber,
          registered_name: dog.name,
          breed: 'Mixed Breed',
          status: 'Active',
          is_primary: true,
        }))
      )
      .select('dog_id'),
    `registrations ${plan.email}`
  );
}

async function readCounts(connection: RushPsqlConnection) {
  return parseRushCounts(await runPsql(connection, ['-At', '-F', '|', '-c', RUSH_COUNT_SQL]));
}

async function seed(count: number): Promise<void> {
  const { connection } = guardTarget();
  const password = requireEnv('RUSH_EXHIBITOR_PASSWORD');
  // Everything that can fail on input or configuration fails BEFORE the seed SQL
  // commits, so a corrected rerun does not trip the SQL's already-applied preflight.
  const plan = planRushFixture(count);
  const client = adminClient(connection);
  await preflightAdmin(client);
  await runPsql(connection, [
    '-f',
    fileURLToPath(new URL('../../../supabase/seed-entry-rush-fixture.sql', import.meta.url)),
  ]);
  await inBatches(plan, exhibitor => createExhibitor(client, exhibitor, password));
  const counts = await readCounts(connection);
  console.log(
    `Seeded rush fixture: ${counts.shows} show, ${counts.dogs} dogs, ${counts.people} exhibitors.`
  );
}

async function removeAuthUsers(client: SupabaseClient): Promise<void> {
  // List everything first: deleting while paging would shift the pages.
  const mine: { id: string; email: string | undefined }[] = [];
  for (let page = 1; ; page += 1) {
    const listed = await client.auth.admin.listUsers({ page, perPage: 200 });
    if (listed.error) throw new Error(`listUsers failed: ${listed.error.message}`);
    mine.push(...listed.data.users.filter(user => isRushEmail(user.email)));
    if (listed.data.users.length < 200) break;
  }
  await inBatches(mine, async user => {
    const removed = await client.auth.admin.deleteUser(user.id);
    if (removed.error) throw new Error(`deleteUser ${user.email} failed: ${removed.error.message}`);
  });
}

async function cleanup(): Promise<void> {
  const { connection } = guardTarget();
  const client = adminClient(connection);
  // Prove the service-role key works before any row is deleted, so a stale key cannot
  // leave the database cleaned and the auth accounts orphaned.
  await preflightAdmin(client);
  const paymentHistory = rushPaymentHistory(
    await runPsql(connection, ['-At', '-F', '|', '-c', RUSH_PAYMENT_HISTORY_SQL])
  );
  if (paymentHistory.length > 0) {
    throw new Error(
      `Refusing to clean up: the rush show has payment history (${paymentHistory.join(', ')}). ` +
        'Payment records are immutable and refunds are never automatic; tear down a paid rehearsal ' +
        'with `teardown`, which removes test-mode records only.'
    );
  }
  // Statement by statement so one slow delete cannot hold a transaction open
  // across the whole fixture, and a failure names the statement that failed.
  for (const statement of RUSH_CLEANUP_STATEMENTS) {
    await runPsql(connection, ['-c', statement]);
  }
  await removeAuthUsers(client);
  await verifyClean();
}

async function verifyClean(): Promise<void> {
  const { connection } = guardTarget();
  const leftovers = rushLeftovers(await readCounts(connection));
  if (leftovers.length > 0) {
    throw new Error(`Entry-rush cleanup is incomplete: ${leftovers.join('; ')}`);
  }
  console.log('Entry-rush fixture is clean: every count is 0.');
}

/** Ledger files written by the rush driver, one array of entries per runner. */
function readLedgers(paths: readonly string[]): RushLedgerEntry[] {
  if (paths.length === 0) throw new Error('reconcile needs at least one ledger file.');
  return paths.flatMap(path => {
    const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'));
    if (!Array.isArray(parsed))
      throw new Error(`${path} is not a rush ledger (expected an array).`);
    return parsed as RushLedgerEntry[];
  });
}

async function reconcile(ledgerPaths: readonly string[]): Promise<void> {
  const { connection } = guardTarget();
  const ledger = readLedgers(ledgerPaths);
  const invariants = rushReconcileViolations(
    parseRushReconcile(await runPsql(connection, ['-At', '-F', '|', '-c', RUSH_RECONCILE_SQL]))
  );
  const lost = compareRushLedger(
    ledger,
    parseRushLedger(await runPsql(connection, ['-At', '-c', RUSH_LEDGER_SQL]))
  );
  const violations = [...invariants, ...lost];
  // The aggregate reads the violations as data (entry-rush-aggregate.ts); the exit status is unchanged.
  const out = process.env.RUSH_RECONCILE_OUT;
  if (out) {
    const report: RushReconcileReport = {
      ledgerFingerprint: rushLedgerFingerprint(ledger),
      exhibitors: ledger.length,
      violations,
    };
    writeFileSync(out, JSON.stringify(report, null, 2));
  }
  if (violations.length > 0) {
    throw new Error(`Entry-rush reconciliation failed:\n${violations.join('\n')}`);
  }
  console.log(`Entry-rush reconciliation passed for ${ledger.length} exhibitors.`);
}

const STRIPE_API = 'https://api.stripe.com/v1';

async function stripeSession(
  key: string,
  id: string,
  expire: boolean
): Promise<RushSessionReadout> {
  const response = await fetch(
    `${STRIPE_API}/checkout/sessions/${encodeURIComponent(id)}${expire ? '/expire' : ''}`,
    {
      method: expire ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(15_000),
    }
  );
  const body = (await response.json()) as {
    id?: string;
    status?: string;
    livemode?: boolean;
    error?: { message?: string };
  };
  if (!response.ok || !body.id || typeof body.livemode !== 'boolean') {
    // Stripe masks keys in its own messages; only the status and message are reported.
    throw new Error(
      `Stripe ${expire ? 'expire' : 'read'} of ${id}: ${response.status} ${body.error?.message ?? ''}`
    );
  }
  if (!['open', 'complete', 'expired'].includes(body.status ?? '')) {
    throw new Error(`Stripe reports ${id} in an unknown state "${body.status}".`);
  }
  return {
    id: body.id,
    status: body.status as RushSessionReadout['status'],
    livemode: body.livemode,
  };
}

/** Expire every still-open rush Checkout Session, so no late payment lands on a deleted cart. */
async function expireOpenSessions(connection: RushPsqlConnection): Promise<void> {
  const rows = parseRushSessionIds(await runPsql(connection, ['-At', '-c', RUSH_SESSION_IDS_SQL]));
  if (rows.length === 0) return;
  const key = assertStripeTestKey(process.env.STRIPE_TEST_SECRET_KEY);
  let expired = 0;
  for (const { id, fulfilled } of rows) {
    const session = await stripeSession(key, id, false);
    if (rushSessionAction(session, fulfilled) === 'expire') {
      const after = await stripeSession(key, id, true);
      if (after.status === 'open') throw new Error(`Stripe left ${id} open after expiring it.`);
      expired += 1;
    }
  }
  console.log(`Checked ${rows.length} rush checkout sessions; expired ${expired} still open.`);
}

/**
 * Paid-rehearsal teardown (owner decision 2026-12-14): expire open sessions, then one transaction
 * that guards, lifts the two immutability triggers, deletes the rush show's test-mode payment
 * history, restores the triggers and runs the ordinary cleanup; then auth accounts, then proof.
 */
async function teardown(): Promise<void> {
  const { connection } = guardTarget();
  const client = adminClient(connection);
  await preflightAdmin(client);
  const dir = mkdtempSync(join(tmpdir(), 'rush-teardown-'));
  try {
    // Ownership first, changing nothing: a refusal here comes before any Stripe call.
    const preflightPath = join(dir, 'preflight.sql');
    writeFileSync(preflightPath, rushTeardownPreflightScript(), { mode: 0o600 });
    await runPsql(connection, ['-f', preflightPath]);
    await expireOpenSessions(connection);
    const scriptPath = join(dir, 'teardown.sql');
    writeFileSync(scriptPath, rushPaidTeardownScript(), { mode: 0o600 });
    await runPsql(connection, ['--single-transaction', '-f', scriptPath]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  const triggerProblems = rushTriggerProblems(
    await runPsql(connection, ['-At', '-c', RUSH_TRIGGER_STATE_SQL])
  );
  if (triggerProblems.length > 0) {
    throw new Error(`Money-history triggers are not back on: ${triggerProblems.join('; ')}`);
  }
  await removeAuthUsers(client);
  await verifyClean();
}

async function main(): Promise<void> {
  const [command, countArg] = process.argv.slice(2);
  if (command === 'seed') {
    const count = Number(countArg ?? RUSH_MAX_EXHIBITORS);
    await seed(count);
  } else if (command === 'cleanup') {
    await cleanup();
  } else if (command === 'verify-clean') {
    await verifyClean();
  } else if (command === 'reconcile') {
    await reconcile(process.argv.slice(3));
  } else if (command === 'teardown') {
    await teardown();
  } else {
    throw new Error(
      'Usage: entry-rush-fixture.ts seed [count] | cleanup | verify-clean | reconcile <ledger.json>... | teardown'
    );
  }
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
