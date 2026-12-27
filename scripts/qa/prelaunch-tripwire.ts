/**
 * Tripwire for standing approvals (MYK9-1485).
 *
 * While myK9 has no real club, agents may merge a green PR and run Deploy
 * myK9Show without asking (docs/agents/standing-approvals.md). Both build only
 * from `main`. `db push` and `functions deploy` are not pre-approved: each
 * review round found another way the unattended version could lose data or
 * overwrite live state (Codex review, PR #3393). This runs before each
 * pre-approved action and exits:
 *   0  standing approvals are ACTIVE, Stripe is in test mode, and every club is
 *      a known test club, read from the myK9 project itself
 *   1  one of those is false (the reason names which): do not run the action
 *   2  it could not decide (no PGPASSWORD, a failed or timed-out command, a
 *      missing or malformed approvals block): do not run the action either
 *   4  `--merge` only (MYK9-2662): everything else passed, but the change being
 *      merged adds a migration, so every pre-approved Deploy myK9Show waits on
 *      `supabase db push`. Under standing approvals: hold with `needs:operator`,
 *      do not merge. An attended session passes `--accept-migration-hold` to get
 *      exit 0 (the message is still printed). The change is `--pr <n>`'s added
 *      files, or, without it, `origin/main...HEAD`; merges run from `main`, where
 *      that diff is empty, so `--merge` there without `--pr` exits 2 (cannot decide).
 *
 * A fourth check, MYK9-1527, runs by default: every 14-digit migration version
 * in origin/main's supabase/migrations/ must be in
 * supabase_migrations.schema_migrations. `supabase db push` is never
 * pre-approved, so a frontend shipped past an unapplied migration reads columns
 * the database lacks. `--merge` skips it, because a merge may legitimately
 * precede its push; a deploy may not (exit 4 above says so out loud). The strict mode is the default so a
 * forgotten flag fails safe.
 *
 * `status: LAUNCHED` (MYK9-3655, owner 2026-12-27) is the mode after the first
 * real club: reviewed merges stay pre-approved and every deploy needs the owner.
 * The plain command exits 1; `--merge --pr <n>` asks no database question and
 * exits 1 only when the PR is live on merge (live-on-merge.ts), keeping the
 * migration hold.
 *
 * The approvals file is read fresh on every run, so flipping the switch takes
 * effect on the next action. Database access is read-only, through psql to the
 * fixed myK9 pooler address below; only PGPASSWORD comes from the environment.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { liveOnMergeHits } from './live-on-merge.ts';

const STATUSES = ['ACTIVE', 'LAUNCHED', 'OFF'] as const;
export type Status = (typeof STATUSES)[number];

export interface Approvals {
  status: Status;
  testClubIds: string[];
}

export interface TripwireFacts {
  /** platform_settings.stripe_livemode; null when unreadable. */
  livemode: boolean | null;
  /** Every live public.clubs id (deleted_at is null, MYK9-2767); null when unreadable. */
  clubIds: string[] | null;
  /** Versions on main absent from schema_migrations; null when unreadable, undefined when not checked. */
  unappliedMigrations?: string[] | null;
}

export interface TripwireResult {
  code: 0 | 1 | 2 | 4;
  reason: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MIGRATION_FILE = /(?:^|\/)(\d{14})_[^/]*\.sql$/;
/** A migration file added at the top of supabase/migrations/; the name may hold spaces. */
const ADDED_MIGRATION = /^supabase\/migrations\/(\d{14})_[^/]*\.sql$/;
const REPO = 'rbeezley/myk9-platform';
const BLOCK = /```standing-approvals\n([\s\S]*?)```/g;

/** The one `standing-approvals` fenced block, or null when it is missing, duplicated or malformed. */
export function parseApprovals(markdown: string): Approvals | null {
  const blocks = [...markdown.matchAll(BLOCK)];
  if (blocks.length !== 1) return null;
  // Exactly `status:`, then `test-clubs:`, then only `- <uuid>` lines. Anything
  // else, such as a second status line, is malformed rather than first-wins.
  const [statusLine, listLine, ...entries] = (blocks[0]?.[1] ?? '')
    .split('\n')
    .map(l => l.trim())
    .filter(Boolean);
  const status = STATUSES.find(s => statusLine === `status: ${s}`);
  if (!status || listLine !== 'test-clubs:') return null;
  const testClubIds: string[] = [];
  for (const line of entries) {
    const id = line.startsWith('- ') ? line.slice(2).trim() : '';
    if (!UUID.test(id)) return null;
    testClubIds.push(id.toLowerCase());
  }
  return { status, testClubIds };
}

/**
 * Timestamped (14-digit) migration versions in `fileNames` that `applied` lacks, sorted. The
 * pre-2026 `NNN_` files are not part of the timestamp convention and are ignored.
 */
export function unappliedMigrations(fileNames: string[], applied: string[]): string[] {
  const have = new Set(applied.map(v => v.trim()));
  const missing = new Set<string>();
  for (const name of fileNames) {
    const version = MIGRATION_FILE.exec(name.trim())?.[1];
    if (version && !have.has(version)) missing.add(version);
  }
  return [...missing].sort();
}

/** 14-digit versions of the migration files among `addedFiles` (repo-relative paths), sorted, deduplicated. */
export function addedMigrationVersions(addedFiles: string[]): string[] {
  const versions = new Set<string>();
  for (const file of addedFiles) {
    const version = ADDED_MIGRATION.exec(file)?.[1];
    if (version) versions.add(version);
  }
  return [...versions].sort();
}

/** The line `--merge` prints when the change adds migrations. */
export function migrationHoldMessage(versions: string[]): string {
  return `this merge adds migration ${versions.join(', ')}: every pre-approved Deploy myK9Show waits on supabase db push until it is applied`;
}

export interface TripwireArgs {
  merge: boolean;
  pr: string | null;
  acceptMigrationHold: boolean;
}

/** `--merge [--pr <n>] [--accept-migration-hold]`, or an error string. The two extras need `--merge`. */
export function parseArgs(argv: string[]): TripwireArgs | string {
  const args: TripwireArgs = { merge: false, pr: null, acceptMigrationHold: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--merge') args.merge = true;
    else if (arg === '--accept-migration-hold') args.acceptMigrationHold = true;
    else if (arg === '--pr') {
      const value = argv[++i];
      if (!value || !/^\d+$/.test(value)) return '--pr needs a pull request number';
      args.pr = value;
    } else
      return `unknown arguments: ${argv.join(' ')} (it takes only --merge, --pr <n> and --accept-migration-hold)`;
  }
  if ((args.pr !== null || args.acceptMigrationHold) && !args.merge)
    return '--pr and --accept-migration-hold only apply with --merge';
  return args;
}

export function evaluateTripwire(
  approvals: Approvals | null,
  facts: TripwireFacts
): TripwireResult {
  if (!approvals)
    return { code: 2, reason: 'the standing-approvals approvals block is missing or malformed' };
  if (approvals.status === 'OFF') return { code: 1, reason: 'standing approvals are OFF' };
  if (approvals.status === 'LAUNCHED')
    return { code: 1, reason: "launched: every Deploy myK9Show needs the owner's OK" };
  if (facts.livemode === null) return { code: 2, reason: 'could not read stripe_livemode' };
  if (facts.livemode) return { code: 1, reason: 'Stripe is in live mode: real money exists' };
  if (facts.clubIds === null) return { code: 2, reason: 'could not read public.clubs' };
  const known = new Set(approvals.testClubIds);
  const unknown = facts.clubIds.filter(id => !known.has(id.toLowerCase()));
  if (unknown.length)
    return { code: 1, reason: `club(s) not on the test-club list: ${unknown.join(', ')}` };
  if (facts.unappliedMigrations === null)
    return { code: 2, reason: 'could not compare main migrations with schema_migrations' };
  if (facts.unappliedMigrations?.length)
    return {
      code: 1,
      reason: `main carries migration(s) not applied to the database: ${facts.unappliedMigrations.join(', ')}; the frontend would ship ahead of its schema`,
    };
  return { code: 0, reason: 'standing approvals apply' };
}

export type Command = (name: string, args: string[], env?: NodeJS.ProcessEnv) => string;

export interface RunOptions {
  /** This checkout's docs/agents/standing-approvals.md. */
  approvalsPath: string;
  argv: string[];
  env: NodeJS.ProcessEnv;
  /** Runs git and psql; injectable for tests. */
  command: Command;
}

const MIGRATIONS_ON_MAIN = 'origin/main:supabase/migrations';
const APPROVALS_ON_MAIN = 'origin/main:docs/agents/standing-approvals.md';
/**
 * The myK9 project, fixed here rather than read from the environment: any other
 * database could be in test mode while production is not, and no check of a
 * caller-supplied URL proved airtight (Codex review, PR #3393).
 */
export const MYK9_DATABASE_URL =
  'postgresql://postgres.sojmvhhwsjxmfistvzbe@aws-1-us-east-2.pooler.supabase.com:5432/postgres';

/** The caller's environment minus every libpq `PG*` variable but the password, so none can redirect psql. */
function psqlEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(env).filter(([key]) => !key.startsWith('PG') || key === 'PGPASSWORD')
  );
}

const isOff = (approvals: Approvals): boolean => approvals.status === 'OFF';

/**
 * This checkout's switch and main's, which the caller has checked agree unless
 * one is OFF (OFF wins). A club counts as a test club only when both lists name it. A worktree cut before
 * the owner merged `status: OFF` must not keep acting (final review, MYK9-1485).
 */
function combine(local: Approvals | null, main: Approvals | null): Approvals | null {
  if (!local || !main) return null;
  return {
    status: local.status === 'OFF' ? 'OFF' : main.status,
    testClubIds: local.testClubIds.filter(id => main.testClubIds.includes(id)),
  };
}

/** Read everything fresh and evaluate. Never throws: a failure is a code-2 result. */
export function runTripwire(options: RunOptions): TripwireResult {
  const parsed = parseArgs(options.argv);
  if (typeof parsed === 'string') return { code: 2, reason: parsed };
  const isMerge = parsed.merge;
  const checkMigrations = !isMerge;
  const read = (load: () => string): Approvals | null => {
    try {
      return parseApprovals(load());
    } catch {
      return null;
    }
  };
  const local = read(() => readFileSync(options.approvalsPath, 'utf8'));
  const onMain = read(() => {
    options.command('git', ['fetch', '-q', 'origin', 'main']);
    return options.command('git', ['show', APPROVALS_ON_MAIN]);
  });
  // ACTIVE on one side and LAUNCHED on the other: each mode skips a check the other
  // makes, so neither may be chosen here.
  if (local && onMain && local.status !== onMain.status && ![local, onMain].some(isOff))
    return {
      code: 2,
      reason: `this checkout says ${local.status} and origin/main says ${onMain.status}: update the checkout, or merge the switch first`,
    };
  const approvals = combine(local, onMain);
  if (approvals?.status === 'LAUNCHED' && isMerge) return launchedMerge(parsed, options.command);
  const prelaunch = approvals?.status === 'ACTIVE';
  // Without a password psql would prompt on a terminal and hang.
  if (prelaunch && !options.env.PGPASSWORD)
    return {
      code: 2,
      reason:
        'PGPASSWORD is not set; run: source supabase/.env && PGPASSWORD="$SUPABASE_DB_PASSWORD" pnpm qa:prelaunch-tripwire',
    };
  const query = (sql: string): string | null => {
    try {
      return options.command(
        'psql',
        [MYK9_DATABASE_URL, '-X', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-c', sql],
        psqlEnv(options.env)
      );
    } catch {
      return null;
    }
  };
  const live = prelaunch
    ? query('select stripe_livemode from public.platform_settings where id = true;')
    : 'f';
  const livemode =
    live === null ? null : live.trim() === 't' ? true : live.trim() === 'f' ? false : null;
  const clubs = prelaunch ? query('select id from public.clubs where deleted_at is null;') : '';
  const clubIds =
    clubs === null
      ? null
      : clubs
          .split('\n')
          .map(s => s.trim())
          .filter(Boolean);
  let unapplied: string[] | null | undefined;
  if (checkMigrations && prelaunch) {
    try {
      const files = options.command('git', ['ls-tree', '-r', '--name-only', MIGRATIONS_ON_MAIN]);
      const rows = query('select version from supabase_migrations.schema_migrations;');
      if (rows === null) unapplied = null;
      else {
        const applied = rows
          .split('\n')
          .map(v => v.trim())
          .filter(Boolean);
        // A malformed version row means the table is not what we think it is: do not guess.
        unapplied = applied.every(v => /^\d+$/.test(v))
          ? unappliedMigrations(files.split('\n'), applied)
          : null;
      }
    } catch {
      unapplied = null;
    }
  }
  const result = evaluateTripwire(approvals, { livemode, clubIds, unappliedMigrations: unapplied });
  return isMerge && result.code === 0
    ? applyMigrationHold(result, parsed, options.command)
    : result;
}

interface PrFile {
  status: string;
  name: string;
  /** The old name of a renamed or copied file, else ''. */
  previous: string;
}

/** Every file a PR changes, or null when the list cannot be read in full. */
function prFiles(pr: string, command: Command): PrFile[] | null {
  try {
    const files: PrFile[] = [];
    // One page at a time: the agent proxy rejects `gh api --paginate`.
    // GitHub lists at most 3000 files (30 pages); a 30th full page may be truncated, so it is
    // "cannot decide" (null), never a pass.
    for (let page = 1; page <= 30; page++) {
      const rows = command('gh', [
        'api',
        `repos/${REPO}/pulls/${pr}/files?per_page=100&page=${page}`,
        '--jq',
        '.[] | .status + " " + .filename + "\\t" + (.previous_filename // "")',
      ])
        .split('\n')
        .filter(Boolean);
      for (const row of rows) {
        const [head = '', previous = ''] = row.split('\t');
        const space = head.indexOf(' ');
        files.push({ status: head.slice(0, space), name: head.slice(space + 1), previous });
      }
      // A short page is the last one.
      if (rows.length < 100) return files;
    }
    return null;
  } catch {
    return null;
  }
}

/** Files the change being merged adds under supabase/migrations/, or null when they cannot be read. */
function addedFiles(pr: string | null, command: Command): string[] | null {
  // Keep files new to the tree: added, or copied/renamed to a new name (a re-timestamped
  // migration is a new version to the database).
  if (pr !== null)
    return (
      prFiles(pr, command)
        ?.filter(f => /^(added|copied|renamed)$/.test(f.status))
        .map(f => f.name) ?? null
    );
  try {
    const diff = command('git', [
      'diff',
      '--name-only',
      '-z',
      // A, C and R: a migration copied or renamed to a new version is new to the database too.
      '--diff-filter=ACR',
      'origin/main...HEAD',
      '--',
      'supabase/migrations',
    ]);
    return diff.split('\0').filter(Boolean);
  } catch {
    return null;
  }
}

/** `--merge` under LAUNCHED: clubs and Stripe mode no longer matter, what a merge puts live does. */
function launchedMerge(args: TripwireArgs, command: Command): TripwireResult {
  if (args.pr === null)
    return { code: 2, reason: 'launched: pass --pr <n> so the changed files can be checked' };
  const files = prFiles(args.pr, command);
  if (files === null) return { code: 2, reason: 'could not read the files this merge changes' };
  const hits = liveOnMergeHits(files.flatMap(f => [f.name, f.previous]).filter(Boolean));
  if (hits.length)
    return {
      code: 1,
      reason: `this is live as soon as it merges, so it needs the owner's OK: ${hits.join(', ')}`,
    };
  return applyMigrationHold(
    { code: 0, reason: 'standing approvals apply to merges' },
    args,
    command
  );
}

/** Exit 4 (or a loud exit 0 under --accept-migration-hold) when a `--merge` adds a migration. */
function applyMigrationHold(
  result: TripwireResult,
  args: TripwireArgs,
  command: Command
): TripwireResult {
  if (args.pr === null) {
    let branch: string;
    try {
      branch = command('git', ['branch', '--show-current']).trim();
    } catch {
      return { code: 2, reason: 'could not tell which branch this checkout is on' };
    }
    // Merges run from main, where the branch diff is empty: without --pr this cannot see the
    // PR's migrations, so it cannot decide (fail closed, never a blind pass).
    if (branch === 'main')
      return {
        code: 2,
        reason: "on main, so the PR's migrations are invisible here: pass --pr <n> to check them",
      };
  }
  const files = addedFiles(args.pr, command);
  if (files === null)
    return {
      code: 2,
      reason: 'could not read the files this merge adds, so migrations are unchecked',
    };
  const versions = addedMigrationVersions(files);
  if (!versions.length) return result;
  const message = migrationHoldMessage(versions);
  if (args.acceptMigrationHold) return { code: 0, reason: `${result.reason}; ${message}` };
  return {
    code: 4,
    reason: `${message}. Under standing approvals hold with needs:operator and do not merge unless every required check and the review gate are green, then pass --accept-migration-hold (owner, 2026-12-18)`,
  };
}

/** Long enough for a slow fetch or pooler connection; a stall becomes an exit-2 result, not a hang. */
export const COMMAND_TIMEOUT_MS = 30_000;

/** The real command runner: throws on a non-zero exit or once `timeoutMs` passes. */
export function runCommand(
  name: string,
  args: string[],
  env?: NodeJS.ProcessEnv,
  timeoutMs = COMMAND_TIMEOUT_MS
): string {
  return execFileSync(name, args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env,
    timeout: timeoutMs,
  });
}

function main(argv: string[]): number {
  const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
  const result = runTripwire({
    approvalsPath: join(repoRoot, 'docs', 'agents', 'standing-approvals.md'),
    argv,
    env: process.env,
    command: runCommand,
  });
  console.log(
    `prelaunch-tripwire: ${result.code === 0 ? 'PASS' : 'STOP'} (exit ${result.code}): ${result.reason}`
  );
  return result.code;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
