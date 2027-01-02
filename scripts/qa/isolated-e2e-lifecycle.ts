import { appendFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

import { LOAD_SHOW_ENTRY_COUNT } from '../../apps/myk9show/src/test/load/loadFixture';
import { ISOLATED_FUNCTION_SECRETS, stageAppEdgeFunctions } from './isolated-e2e-functions';
import { LOCAL_E2E_PROJECT_REF, resolveIsolatedE2eTarget } from './isolated-e2e-target';
import { nativeStatusToEnv, withRuntimeEnv, type E2eRuntime } from './isolated-e2e-native';
import { currentRuntime, prepareNative, runSpec, teardown } from './isolated-e2e-native-lifecycle';
import { describePortHolder, detectBindFailurePort } from './port-conflict-diagnostics';

export interface LocalSupabaseEnvironment {
  apiUrl: string;
  anonKey: string;
  serviceRoleKey: string;
  dbUrl: string;
}

const REQUIRED_STATUS_KEYS = ['API_URL', 'ANON_KEY', 'SERVICE_ROLE_KEY', 'DB_URL'] as const;
const DEMO_SHOW_ID = 'dededede-0000-0000-0000-000000000010';
// edge-runtime is served since MYK9-971: the waitlist journey drives the app's edge functions.
const UNUSED_BROWSER_SUITE_SERVICES = [
  'imgproxy',
  'logflare',
  'mailpit',
  'postgres-meta',
  'studio',
  'supavisor',
  'vector',
] as const;

const POST_SEED_ASSERTION = `
SELECT
  (SELECT count(*) FROM public.shows WHERE id = '${DEMO_SHOW_ID}'),
  (SELECT count(*) FROM public.classes c JOIN public.trials t ON t.id = c.trial_id WHERE t.show_id = '${DEMO_SHOW_ID}'),
  (SELECT count(*) FROM public.judge_assignments ja JOIN public.classes c ON c.id = ja.class_id JOIN public.trials t ON t.id = c.trial_id WHERE t.show_id = '${DEMO_SHOW_ID}'),
  (SELECT count(*) FROM public.user_roles ur JOIN public.roles r ON r.id = ur.role_id WHERE ur.is_active AND r.name IN ('secretary', 'club_admin', 'judge', 'steward', 'chairman')),
  (SELECT count(*) FROM public.entries WHERE show_id = '${DEMO_SHOW_ID}'),
  (SELECT count(*) FROM public.dogs d JOIN public.people p ON p.id = d.owner_id WHERE d.id::text LIKE 'a1090000-%' AND lower(p.email) = 'exhibitor@myk9t.com');
`;

// MYK9-1331: the seeds must leave nothing cron-waitlist-expiration can turn into
// an entry, or the */15 tick after every reseed moves the demo show off the 517
// that loadFixturePreflight requires. This runs the cron's promotion path (its
// candidate list, then promote_waitlist_entry_from_cron on every waiting row, a
// superset of what the cron tries) and fails if any entry count changes. The
// positive control then turns automatic offers on and requires the same path to
// create an entry, so a check that cannot fail fails loudly instead. psql wraps
// it in BEGIN/ROLLBACK, and the control rolls itself back, so nothing persists.
export const WAITLIST_PROMOTION_POST_SEED_CHECK = `
DO $$
DECLARE
  v_waiting integer;
  v_before bigint;
  v_after bigint;
  v_control_after bigint;
  v_row record;
BEGIN
  SELECT count(*) INTO v_waiting FROM public.waitlist_entries WHERE status = 'waiting';
  IF v_waiting = 0 THEN
    RAISE EXCEPTION 'MYK9-1331 check is vacuous: the seeds left no waiting wait-list row';
  END IF;

  SELECT count(*) INTO v_before FROM public.entries;
  FOR v_row IN
    SELECT waitlist_entry_id AS id FROM public.list_waitlist_offer_candidates()
    UNION
    SELECT id FROM public.waitlist_entries WHERE status = 'waiting'
  LOOP
    PERFORM public.promote_waitlist_entry_from_cron(v_row.id);
  END LOOP;
  SELECT count(*) INTO v_after FROM public.entries;
  IF v_after <> v_before THEN
    RAISE EXCEPTION 'MYK9-1331: the waitlist cron would add % entr(ies) to the seeded data',
      v_after - v_before;
  END IF;

  BEGIN
    UPDATE public.shows SET waitlist_auto_offer = true WHERE id = '${DEMO_SHOW_ID}';
    FOR v_row IN SELECT id FROM public.waitlist_entries WHERE status = 'waiting' LOOP
      PERFORM public.promote_waitlist_entry_from_cron(v_row.id);
    END LOOP;
    SELECT count(*) INTO v_control_after FROM public.entries;
    RAISE EXCEPTION USING ERRCODE = 'XM131', MESSAGE = 'roll back the positive control';
  EXCEPTION WHEN SQLSTATE 'XM131' THEN
    NULL;
  END;
  IF v_control_after <= v_before THEN
    RAISE EXCEPTION 'MYK9-1331 positive control: with automatic offers on, the cron path promoted nothing, so the check above proves nothing';
  END IF;
END;
$$;
`;

export function parseSupabaseStatusEnv(output: string): Record<string, string> {
  const values: Record<string, string> = {};

  for (const line of output.split(/\r?\n/)) {
    const match = line.match(/^([A-Z][A-Z0-9_]*)=(.*)$/);
    if (!match) continue;

    // Both groups are mandatory on a match; this narrows the index signature's
    // `string | undefined` without `!` or `as` (MYK9-540).
    const key = match[1];
    const raw = match[2];
    if (key === undefined || raw === undefined) continue;

    const value = raw.trim();
    values[key] =
      value.length >= 2 &&
      ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'")))
        ? value.slice(1, -1)
        : value;
  }

  return values;
}

export function localSupabaseEnvironmentFromStatus(output: string): LocalSupabaseEnvironment {
  const values = parseSupabaseStatusEnv(output);
  const missing = REQUIRED_STATUS_KEYS.filter(key => !values[key]);
  if (missing.length > 0) {
    throw new Error(`Supabase local status is missing: ${missing.join(', ')}`);
  }

  // `missing` above already proves every required key is present and non-empty;
  // `required` restates that for `tsc`, which cannot carry the filter's result
  // into the reads. Its throw is unreachable after that check (MYK9-540).
  const required = (key: (typeof REQUIRED_STATUS_KEYS)[number]): string => {
    const value = values[key];
    if (value === undefined) {
      throw new Error(`Supabase local status is missing: ${key}`);
    }
    return value;
  };

  return {
    apiUrl: required('API_URL'),
    anonKey: required('ANON_KEY'),
    serviceRoleKey: required('SERVICE_ROLE_KEY'),
    dbUrl: required('DB_URL'),
  };
}

export function buildJobEnvironment(local: LocalSupabaseEnvironment): Record<string, string> {
  return {
    MYK9_E2E_APPROVED_PROJECT_REFS: LOCAL_E2E_PROJECT_REF,
    MYK9_E2E_SUPABASE_PROJECT_REF: LOCAL_E2E_PROJECT_REF,
    MYK9_E2E_SUPABASE_URL: local.apiUrl,
    MYK9_E2E_SUPABASE_ANON_KEY: local.anonKey,
    VITE_SUPABASE_URL: local.apiUrl,
    VITE_SUPABASE_ANON_KEY: local.anonKey,
    SUPABASE_SERVICE_ROLE_KEY: local.serviceRoleKey,
    SUPABASE_DB_URL: local.dbUrl,
    // The local edge runtime's test-only cron secret, so a spec can run a cron on demand.
    MYK9_E2E_CRON_SECRET: ISOLATED_FUNCTION_SECRETS.CRON_SECRET,
    // The local stripe-webhook's dummy signing secret: Stripe cannot reach the runner, so the
    // wait-list journey's paid leg signs and delivers the real event itself (MYK9-971).
    MYK9_E2E_STRIPE_WEBHOOK_SECRET: ISOLATED_FUNCTION_SECRETS.STRIPE_WEBHOOK_SECRET,
  };
}

export function buildGithubEnvLines(local: LocalSupabaseEnvironment): string {
  const values = buildJobEnvironment(local);
  return `${Object.entries(values)
    .map(([key, value]) => `${key}=${value}`)
    .join('\n')}\n`;
}

export function resolveSupabaseCliCommand(env: NodeJS.ProcessEnv = process.env): string {
  return env.SUPABASE_CLI_BIN?.trim() || 'supabase';
}

export function localSupabaseStartArgs(): string[] {
  return ['start', '--exclude', UNUSED_BROWSER_SUITE_SERVICES.join(',')];
}

function redactLifecycleOutput(output: string): string {
  return output
    .replace(
      /\b(ANON_KEY|SERVICE_ROLE_KEY|JWT_SECRET|DB_URL|POSTGRES_PASSWORD)=(?:"[^"]*"|'[^']*'|\S+)/g,
      '$1=[redacted]'
    )
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, '[redacted-jwt]')
    .replace(/\bpostgres(?:ql)?:\/\/[^@\s]+@/g, 'postgresql://[redacted]@')
    .trim()
    .slice(-4000);
}

export function formatLifecycleFailure(label: string, detail = ''): string {
  const safeDetail = redactLifecycleOutput(detail);
  return safeDetail ? `${label} failed: ${safeDetail}` : `${label} failed`;
}

function capturedFailureOutput(error: unknown): string {
  if (!error || typeof error !== 'object') return '';

  const failure = error as { stderr?: string | Buffer; stdout?: string | Buffer };
  return [failure.stderr, failure.stdout]
    .map(value => (Buffer.isBuffer(value) ? value.toString('utf8') : (value ?? '')))
    .filter(Boolean)
    .join('\n');
}

export function runCommand(
  label: string,
  command: string,
  args: string[],
  env: NodeJS.ProcessEnv,
  options: { silent?: boolean } = {}
) {
  try {
    execFileSync(command, args, {
      cwd: process.cwd(),
      env,
      encoding: options.silent ? 'utf8' : undefined,
      stdio: options.silent ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    });
  } catch (error) {
    throw new Error(
      formatLifecycleFailure(label, options.silent ? capturedFailureOutput(error) : '')
    );
  }
}

export function captureCommand(
  label: string,
  command: string,
  args: string[],
  env: NodeJS.ProcessEnv
) {
  try {
    return execFileSync(command, args, {
      cwd: process.cwd(),
      env,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'inherit'],
    });
  } catch {
    throw new Error(formatLifecycleFailure(label));
  }
}

export function readLocalEnvironment(
  env: NodeJS.ProcessEnv,
  runtime: E2eRuntime = 'docker'
): LocalSupabaseEnvironment {
  const status =
    runtime === 'native'
      ? nativeStatusToEnv(
          captureCommand(
            'Supabase status',
            resolveSupabaseCliCommand(env),
            ['status', '--output-format', 'json'],
            withRuntimeEnv(env, runtime)
          )
        )
      : captureCommand(
          'Supabase status',
          resolveSupabaseCliCommand(env),
          ['status', '-o', 'env'],
          env
        );
  return localSupabaseEnvironmentFromStatus(status);
}

function writeJobEnvironment(local: LocalSupabaseEnvironment) {
  const githubEnvPath = process.env.GITHUB_ENV;
  if (githubEnvPath) {
    appendFileSync(githubEnvPath, buildGithubEnvLines(local), 'utf8');
  }
}

/**
 * MYK9-2181: the landing capture wants the demo show as a small trial reads, so its job sets
 * MYK9_E2E_LOAD_FIXTURE=false and the 63-dog load fixture is not seeded. Every other caller
 * leaves it unset and gets the full fixture, as before.
 */
export function seedsLoadFixture(env: NodeJS.ProcessEnv): boolean {
  return env.MYK9_E2E_LOAD_FIXTURE !== 'false';
}

/**
 * Whether the post-seed counts ("show|classes|assignments|roles|entries|demo-owned load dogs")
 * are the fixture's.
 */
export function postSeedCountsOk(output: string, withLoadFixture: boolean): boolean {
  const [showCount, classCount, assignmentCount, roleGrantCount, entryCount, demoOwnedLoadDogs] =
    output.split('|');
  if (
    showCount !== '1' ||
    Number(classCount) <= 0 ||
    Number(assignmentCount) <= 0 ||
    Number(roleGrantCount) <= 0 ||
    // MYK9-3922: the demo exhibitor owns no load dog.
    demoOwnedLoadDogs !== '0'
  ) {
    return false;
  }
  // The canonical count is required of every caller that seeds the load fixture, which is
  // every caller but the landing capture (isolated-e2e-migration-chain.test.ts pins this).
  if (withLoadFixture) {
    if (entryCount !== String(LOAD_SHOW_ENTRY_COUNT)) return false;
    return true;
  }
  const entries = Number(entryCount);
  return entries > 0 && entries < LOAD_SHOW_ENTRY_COUNT;
}

function runPostSeedAssertions(local: LocalSupabaseEnvironment, env: NodeJS.ProcessEnv) {
  const output = captureCommand(
    'Post-seed fixture verification',
    'psql',
    [local.dbUrl, '-v', 'ON_ERROR_STOP=1', '-At', '-F', '|', '-c', POST_SEED_ASSERTION],
    env
  ).trim();

  const withLoadFixture = seedsLoadFixture(env);
  if (!postSeedCountsOk(output, withLoadFixture)) {
    const entries = withLoadFixture
      ? `${LOAD_SHOW_ENTRY_COUNT} entries`
      : `the demo seed's own entries (fewer than ${LOAD_SHOW_ENTRY_COUNT})`;
    throw new Error(
      `Post-seed fixture verification failed for MYK9-109: expected show/classes/assignments/roles and ${entries}, and no load dog owned by the demo exhibitor; received ${output}`
    );
  }
}

function seedIsolatedAccounts(local: LocalSupabaseEnvironment, env: NodeJS.ProcessEnv) {
  runCommand(
    'Isolated E2E account database seed',
    'psql',
    [local.dbUrl, '-v', 'ON_ERROR_STOP=1', '-f', 'supabase/seed-isolated-e2e-accounts.sql'],
    env
  );
}

function seedIsolatedPlatformGrants(local: LocalSupabaseEnvironment, env: NodeJS.ProcessEnv) {
  runCommand(
    'Isolated E2E platform grant mirror',
    'psql',
    [local.dbUrl, '-v', 'ON_ERROR_STOP=1', '-f', 'supabase/seed-isolated-e2e-platform-grants.sql'],
    env
  );
}

export function resetAndSeed(
  local: LocalSupabaseEnvironment,
  baseEnv: NodeJS.ProcessEnv,
  options: { skipDbReset?: boolean } = {}
) {
  const jobEnv = { ...baseEnv, ...buildJobEnvironment(local) };
  resolveIsolatedE2eTarget(jobEnv);

  // A freshly started native stack already has every migration applied and nothing seeded.
  if (!options.skipDbReset) {
    runCommand(
      'Supabase database reset',
      resolveSupabaseCliCommand(jobEnv),
      ['db', 'reset'],
      jobEnv
    );
  }
  seedIsolatedPlatformGrants(local, jobEnv);
  runCommand(
    'E2E account setup',
    'pnpm',
    ['--dir', 'apps/myk9show', 'exec', 'tsx', 'scripts/setup-e2e-test-users.ts'],
    { ...jobEnv, MYK9_E2E_AUTH_ONLY: 'true' }
  );
  seedIsolatedAccounts(local, jobEnv);
  runCommand(
    'Deterministic demo seed',
    'psql',
    [local.dbUrl, '-v', 'ON_ERROR_STOP=1', '-f', 'supabase/seed-demo.sql'],
    jobEnv
  );
  // The MYK9-109 load fixture is opt-in since MYK9-558, so a staging reseed
  // stays lean. This local, throwaway database keeps the full fixture the
  // isolated suite has always run against (asserted below).
  if (seedsLoadFixture(jobEnv)) {
    runCommand(
      'Load dog owner seed',
      'psql',
      [local.dbUrl, '-v', 'ON_ERROR_STOP=1', '-f', 'supabase/seed-isolated-e2e-load-owners.sql'],
      jobEnv
    );
    runCommand(
      'Load fixture seed',
      'psql',
      [local.dbUrl, '-v', 'ON_ERROR_STOP=1', '-f', 'supabase/seed-load-fixture.sql'],
      jobEnv
    );
  }
  seedIsolatedAccounts(local, jobEnv);
  runPostSeedAssertions(local, jobEnv);
  runCommand(
    'Post-seed wait-list promotion check (MYK9-1331)',
    'psql',
    [
      local.dbUrl,
      '-X',
      '-q',
      '-v',
      'ON_ERROR_STOP=1',
      '-c',
      'BEGIN',
      '-c',
      WAITLIST_PROMOTION_POST_SEED_CHECK,
      '-c',
      'ROLLBACK',
    ],
    jobEnv
  );
}

export function assertPreparationIntent(env: NodeJS.ProcessEnv) {
  if (env.MYK9_PLAYWRIGHT_REGRESSION_ENABLED !== 'true') {
    throw new Error('Set MYK9_PLAYWRIGHT_REGRESSION_ENABLED=true before preparing E2E data');
  }
  if (env.MYK9_PLAYWRIGHT_REGRESSION_TARGET !== 'isolated') {
    throw new Error('Set MYK9_PLAYWRIGHT_REGRESSION_TARGET=isolated before preparing E2E data');
  }
  if (env.MYK9_E2E_APPROVED_PROJECT_REFS !== LOCAL_E2E_PROJECT_REF) {
    throw new Error('The local preparation command requires MYK9_E2E_APPROVED_PROJECT_REFS=local');
  }
  if (env.MYK9_E2E_SUPABASE_PROJECT_REF !== LOCAL_E2E_PROJECT_REF) {
    throw new Error('The local preparation command requires MYK9_E2E_SUPABASE_PROJECT_REF=local');
  }
}

function prepare() {
  if (currentRuntime(process.env) === 'native') return prepareNative();
  assertPreparationIntent(process.env);
  const staged = stageAppEdgeFunctions(process.cwd(), process.env);
  console.log(`Staged ${staged.functionDirs.length} app edge functions beside the root ones`);
  try {
    runCommand(
      'Supabase start',
      resolveSupabaseCliCommand(process.env),
      localSupabaseStartArgs(),
      process.env,
      {
        silent: true,
      }
    );
  } catch (error) {
    const port = detectBindFailurePort(error instanceof Error ? error.message : String(error));
    if (port !== null) console.error(describePortHolder(port));
    throw error;
  }
  const local = readLocalEnvironment(process.env);
  const jobEnv = { ...process.env, ...buildJobEnvironment(local) };
  resolveIsolatedE2eTarget(jobEnv);
  writeJobEnvironment(local);
  resetAndSeed(local, jobEnv);
  console.log(`Isolated E2E target prepared: ${LOCAL_E2E_PROJECT_REF}`);
}

function reset() {
  if (currentRuntime(process.env) === 'native') return prepareNative();
  const local = readLocalEnvironment(process.env);
  const jobEnv = { ...process.env, ...buildJobEnvironment(local) };
  resolveIsolatedE2eTarget(jobEnv);
  writeJobEnvironment(local);
  resetAndSeed(local, jobEnv);
  console.log(`Isolated E2E target reset: ${LOCAL_E2E_PROJECT_REF}`);
}

function stop() {
  runCommand(
    'Supabase stop',
    resolveSupabaseCliCommand(process.env),
    ['stop', '--no-backup'],
    process.env
  );
  console.log('Isolated E2E target stopped');
}

export function main(command = process.argv[2] ?? 'prepare', args = process.argv.slice(3)) {
  if (command === 'prepare') prepare();
  else if (command === 'run') runSpec(args);
  else if (command === 'teardown') teardown();
  else if (command === 'reset') reset();
  else if (command === 'stop') stop();
  else throw new Error(`Unknown isolated E2E lifecycle command: ${command}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
