import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {
  DEFAULT_QUIET_WINDOW_MS,
  drainScoringWork,
  SCORING_WORKER_QUERY_FRAGMENT,
  type RollbackSample,
} from '../src/test/load/loadTeardown';

const execFileAsync = promisify(execFile);

const databaseUrl = process.env.SUPABASE_DB_URL;
if (!databaseUrl) throw new Error('Missing SUPABASE_DB_URL for load cleanup.');
const ownedSinceUs = Number(process.env.LOAD_TEST_OWNED_SINCE_US);
if (!Number.isSafeInteger(ownedSinceUs) || ownedSinceUs <= 0) {
  throw new Error('Missing or invalid LOAD_TEST_OWNED_SINCE_US for load cleanup.');
}

const psqlEnvironment = {
  ...process.env,
  PGPASSWORD: process.env.SUPABASE_DB_PASSWORD,
};

async function runPsql(sql: string): Promise<string> {
  const result = await execFileAsync(
    'psql',
    [databaseUrl!, '-X', '-v', 'ON_ERROR_STOP=1', '-At', '-F', '|', '-c', sql],
    { env: psqlEnvironment, maxBuffer: 1_000_000 }
  );
  return result.stdout.trim();
}

async function cancelScoringWorkers(): Promise<void> {
  await runPsql(`
    SELECT pg_cancel_backend(pg_stat_activity.pid)
    FROM pg_stat_activity
    WHERE pg_stat_activity.pid <> pg_backend_pid()
      AND pg_stat_activity.datname = current_database()
      AND pg_stat_activity.state <> 'idle'
      AND pg_stat_activity.query ILIKE '%${SCORING_WORKER_QUERY_FRAGMENT}%'
      AND pg_stat_activity.query_start >= to_timestamp(${ownedSinceUs} / 1000000.0);
  `);
}

async function readRollbackSample(): Promise<RollbackSample> {
  const output = await runPsql(`
    SELECT
      count(*) FILTER (
        WHERE pg_stat_activity.pid <> pg_backend_pid()
          AND pg_stat_activity.datname = current_database()
          AND pg_stat_activity.state <> 'idle'
          AND pg_stat_activity.query ILIKE '%${SCORING_WORKER_QUERY_FRAGMENT}%'
      ),
      pg_stat_database.xact_rollback
    FROM pg_stat_activity
    CROSS JOIN pg_stat_database
    WHERE pg_stat_database.datname = current_database()
    GROUP BY pg_stat_database.xact_rollback;
  `);
  const [scoringWorkers, rollbackCount] = output.split('|').map(Number);
  if (!Number.isSafeInteger(scoringWorkers) || !Number.isSafeInteger(rollbackCount)) {
    throw new Error('Load cleanup received an invalid rollback sample.');
  }
  return { scoringWorkers, rollbackCount };
}

export async function drainScoringWorkers(): Promise<void> {
  const samples = await drainScoringWork(
    {
      cancelScoringWorkers,
      readRollbackSample,
      now: () => Date.now(),
      sleep: milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds)),
    },
    { quietWindowMs: DEFAULT_QUIET_WINDOW_MS }
  );
  console.log(
    `Scoring workers are zero and the rollback counter stayed at ${samples.at(-1)?.rollbackCount} for at least ${DEFAULT_QUIET_WINDOW_MS / 1_000} s (${samples.length} samples).`
  );
}

if (import.meta.url === `file://${process.argv[1]}`) {
  drainScoringWorkers().catch(error => {
    console.error(error instanceof Error ? error.message : 'Load cleanup failed.');
    process.exitCode = 1;
  });
}
