/**
 * Entry-rush fixture: seed, verify and clean up (MYK9-3024).
 *
 *   pnpm exec tsx scripts/entry-rush-fixture.ts seed 400
 *   pnpm exec tsx scripts/entry-rush-fixture.ts cleanup
 *   pnpm exec tsx scripts/entry-rush-fixture.ts verify-clean
 *
 * Needs an approved window, like every load script:
 *   LOAD_TEST_CLOUD_APPROVED=true
 *   LOAD_TEST_APPROVED_PROJECT_REFS=<ref>   LOAD_TEST_PROJECT_REF=<ref>
 *   SUPABASE_DB_URL (passwordless), SUPABASE_DB_PASSWORD, SUPABASE_SERVICE_ROLE_KEY
 *   RUSH_EXHIBITOR_PASSWORD   (one shared test password; never printed)
 * Stripe is never touched: no Stripe key is read here.
 */
import { execFile } from 'node:child_process';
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

const execFileAsync = promisify(execFile);
const CONCURRENCY = 8;

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing ${name} for the entry-rush fixture.`);
  return value;
}

function guardTarget(): { ref: string; connection: RushPsqlConnection } {
  if (process.env.LOAD_TEST_CLOUD_APPROVED !== 'true') {
    throw new Error('Refusing to run: LOAD_TEST_CLOUD_APPROVED=true is not set.');
  }
  const ref = requireEnv('LOAD_TEST_PROJECT_REF');
  const approved = requireEnv('LOAD_TEST_APPROVED_PROJECT_REFS')
    .split(',')
    .map(value => value.trim());
  if (!approved.includes(ref)) {
    throw new Error(`Refusing to run: project ${ref} is not in LOAD_TEST_APPROVED_PROJECT_REFS.`);
  }
  const connection = assertRushTargetAgrees({
    projectRef: ref,
    dbUrl: requireEnv('SUPABASE_DB_URL'),
    supabaseUrlOverride: process.env.LOAD_TEST_SUPABASE_URL,
  });
  return { ref, connection };
}

async function runPsql(connection: RushPsqlConnection, args: readonly string[]): Promise<string> {
  // The URL is never passed to psql: explicit parts only (see assertRushTargetAgrees).
  const result = await execFileAsync('psql', ['-X', '-v', 'ON_ERROR_STOP=1', ...args], {
    env: rushPsqlEnv(connection, requireEnv('SUPABASE_DB_PASSWORD'), process.env),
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

/** Hosted project by ref; a loopback LOAD_TEST_SUPABASE_URL is allowed for an isolated local stack only. */
function supabaseUrl(ref: string): string {
  const override = process.env.LOAD_TEST_SUPABASE_URL;
  if (!override) return `https://${ref}.supabase.co`;
  const host = new URL(override).hostname;
  if (host !== '127.0.0.1' && host !== 'localhost') {
    throw new Error('LOAD_TEST_SUPABASE_URL may only point at a loopback address.');
  }
  return override;
}

function adminClient(ref: string): SupabaseClient {
  return createClient(supabaseUrl(ref), requireEnv('SUPABASE_SERVICE_ROLE_KEY'), {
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
  const { ref, connection } = guardTarget();
  const password = requireEnv('RUSH_EXHIBITOR_PASSWORD');
  // Everything that can fail on input or configuration fails BEFORE the seed SQL
  // commits, so a corrected rerun does not trip the SQL's already-applied preflight.
  const plan = planRushFixture(count);
  const client = adminClient(ref);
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
  const { ref, connection } = guardTarget();
  const client = adminClient(ref);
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
        'only through the paid-rehearsal teardown that ships with the checkout driver.'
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

async function main(): Promise<void> {
  const [command, countArg] = process.argv.slice(2);
  if (command === 'seed') {
    const count = Number(countArg ?? RUSH_MAX_EXHIBITORS);
    await seed(count);
  } else if (command === 'cleanup') {
    await cleanup();
  } else if (command === 'verify-clean') {
    await verifyClean();
  } else {
    throw new Error('Usage: entry-rush-fixture.ts seed [count] | cleanup | verify-clean');
  }
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
