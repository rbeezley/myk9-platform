import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import {
  addedMigrationVersions,
  type Approvals,
  evaluateTripwire,
  migrationHoldMessage,
  parseApprovals,
  runCommand,
  runTripwire,
  type TripwireFacts,
  unappliedMigrations,
} from './prelaunch-tripwire.ts';

const CLUB_A = '11111111-1111-4111-8111-111111111111';
const CLUB_B = '22222222-2222-4222-8222-222222222222';
const STRANGER = '33333333-3333-4333-8333-333333333333';

const approvals: Approvals = { status: 'ACTIVE', testClubIds: [CLUB_A, CLUB_B] };
const clean: TripwireFacts = { livemode: false, clubIds: [CLUB_A, CLUB_B] };

function block(status: string, ids: string[] = [CLUB_A, CLUB_B]): string {
  const fence = '```';
  return [
    '# Standing approvals',
    '',
    `${fence}standing-approvals`,
    `status: ${status}`,
    'test-clubs:',
    ...ids.map(id => `  - ${id}`),
    fence,
    '',
  ].join('\n');
}

describe('evaluateTripwire', () => {
  it.each<[string, Approvals | null, TripwireFacts, 0 | 1 | 2, string]>([
    ['no approvals block', null, clean, 2, 'approvals block'],
    ['approvals OFF', { ...approvals, status: 'OFF' }, clean, 1, 'OFF'],
    ['livemode unreadable', approvals, { ...clean, livemode: null }, 2, 'stripe_livemode'],
    ['livemode on', approvals, { ...clean, livemode: true }, 1, 'live'],
    ['clubs unreadable', approvals, { ...clean, clubIds: null }, 2, 'clubs'],
    ['an unknown club', approvals, { ...clean, clubIds: [CLUB_A, STRANGER] }, 1, STRANGER],
  ])('%s', (_label, a, facts, code, reason) => {
    expect(evaluateTripwire(a, facts)).toEqual({ code, reason: expect.stringContaining(reason) });
  });

  it('passes when every club is a test club and nothing is live', () => {
    expect(evaluateTripwire(approvals, clean).code).toBe(0);
  });

  it('reports the first failing check: approvals before livemode before clubs', () => {
    const worst: TripwireFacts = { livemode: true, clubIds: [STRANGER] };
    expect(evaluateTripwire({ ...approvals, status: 'OFF' }, worst).reason).toContain('OFF');
    expect(evaluateTripwire(approvals, worst).reason).toContain('live');
  });
});

describe('parseApprovals', () => {
  it('reads the status and the test clubs', () => {
    expect(parseApprovals(block('ACTIVE'))).toEqual({
      status: 'ACTIVE',
      testClubIds: [CLUB_A, CLUB_B],
    });
    expect(parseApprovals(block('OFF'))?.status).toBe('OFF');
  });

  it.each([
    ['no block', '# nothing here\n'],
    ['two blocks', block('ACTIVE') + block('ACTIVE')],
    ['no status line', block('ACTIVE').replace('status: ACTIVE\n', '')],
    ['lower-case status', block('active')],
    ['no test-clubs line', block('ACTIVE').replace('test-clubs:\n', '')],
    ['a test-club entry that is not a uuid', block('ACTIVE', ['not-a-uuid'])],
    ['a second status line', block('ACTIVE').replace('test-clubs:', 'status: OFF\ntest-clubs:')],
    [
      'a second test-clubs list',
      block('ACTIVE').replace(`- ${CLUB_B}`, `- ${CLUB_B}\ntest-clubs:`),
    ],
    ['an unknown field', block('ACTIVE').replace('test-clubs:', 'paused: true\ntest-clubs:')],
    [
      'a line after the club list',
      block('ACTIVE').replace(`- ${CLUB_B}`, `- ${CLUB_B}\nstatus: OFF`),
    ],
  ])('returns null for %s', (_label, markdown) => {
    expect(parseApprovals(markdown)).toBeNull();
  });
});

describe('runTripwire (the CLI core)', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });
  const POOLER =
    'postgresql://postgres.sojmvhhwsjxmfistvzbe@aws-1-us-east-2.pooler.supabase.com:5432/postgres';
  const env = { PGPASSWORD: 'secret' };

  /** A checkout with its own approvals file, main's copy, and stub git/psql. */
  function setup(main: { status?: string; fails?: boolean } = {}) {
    const dir = mkdtempSync(join(tmpdir(), 'tripwire-'));
    dirs.push(dir);
    const approvalsPath = join(dir, 'standing-approvals.md');
    const calls: string[][] = [];
    const psqlEnvs: NodeJS.ProcessEnv[] = [];
    const command = (name: string, args: string[], cmdEnv?: NodeJS.ProcessEnv): string => {
      calls.push([name, ...args]);
      if (name === 'psql') psqlEnvs.push(cmdEnv ?? {});
      if (name === 'git' && args[0] === 'fetch') return '';
      if (name === 'git' && args[0] === 'ls-tree') return '20261029043900_a.sql\n';
      if (name === 'git' && args[0] === 'show') {
        if (main.fails) throw new Error('fatal: invalid object name');
        return block(main.status ?? 'ACTIVE');
      }
      const sql = args[args.length - 1] ?? '';
      if (sql.includes('schema_migrations')) return '20261029043900\n';
      if (sql.includes('platform_settings')) return 'f\n';
      if (sql.includes('public.clubs')) return `${CLUB_A}\n${CLUB_B}\n`;
      throw new Error(`unexpected command ${name} ${args.join(' ')}`);
    };
    const run = (argv: string[] = []) => runTripwire({ approvalsPath, argv, env, command });
    return { approvalsPath, command, calls, psqlEnvs, run };
  }

  it('reads only live clubs: a removed (soft-deleted) club never stops it (MYK9-2767)', () => {
    const { approvalsPath, run, calls } = setup();
    writeFileSync(approvalsPath, block('ACTIVE'));
    expect(run().code).toBe(0);
    const clubQuery = calls.find(
      c => c[0] === 'psql' && (c[c.length - 1] ?? '').includes('public.clubs')
    );
    expect(clubQuery?.[clubQuery.length - 1]).toMatch(/where\s+deleted_at\s+is\s+null/i);
  });

  it('re-reads the approvals file on every run', () => {
    const { approvalsPath, run } = setup();
    writeFileSync(approvalsPath, block('ACTIVE'));
    expect(run().code).toBe(0);
    writeFileSync(approvalsPath, block('OFF'));
    expect(run().code).toBe(1);
  });

  it("stops when main's copy says OFF even though the checkout says ACTIVE", () => {
    const { approvalsPath, run, calls } = setup({ status: 'OFF' });
    writeFileSync(approvalsPath, block('ACTIVE'));
    expect(run()).toEqual({ code: 1, reason: expect.stringContaining('OFF') });
    expect(calls.some(c => c[0] === 'git' && c[1] === 'fetch')).toBe(true);
  });

  it("cannot decide when main's copy cannot be read", () => {
    const { approvalsPath, run } = setup({ fails: true });
    writeFileSync(approvalsPath, block('ACTIVE'));
    expect(run().code).toBe(2);
  });

  it('cannot decide without PGPASSWORD', () => {
    const { approvalsPath, command } = setup();
    writeFileSync(approvalsPath, block('ACTIVE'));
    expect(runTripwire({ approvalsPath, argv: [], env: {}, command })).toEqual({
      code: 2,
      reason: expect.stringContaining(
        'PGPASSWORD="$SUPABASE_DB_PASSWORD" pnpm qa:prelaunch-tripwire'
      ),
    });
  });

  it('always queries the myK9 pooler, whatever the environment says', () => {
    const { approvalsPath, command, calls, psqlEnvs } = setup();
    writeFileSync(approvalsPath, block('ACTIVE'));
    const hostile = {
      PGPASSWORD: 'secret',
      PATH: '/usr/bin',
      MYK9_MIGRATION_DATABASE_URL: 'postgresql://postgres@127.0.0.1:54322/postgres',
      PGHOST: '127.0.0.1',
      PGSERVICE: 'local',
      PGDATABASE: 'other',
    };
    expect(runTripwire({ approvalsPath, argv: [], env: hostile, command }).code).toBe(0);
    const psqlCalls = calls.filter(c => c[0] === 'psql');
    expect(psqlCalls.length).toBeGreaterThan(0);
    for (const c of psqlCalls) expect(c[1]).toBe(POOLER);
    for (const e of psqlEnvs) {
      expect(Object.keys(e).filter(k => k.startsWith('PG'))).toEqual(['PGPASSWORD']);
      expect(e).toMatchObject({ PGPASSWORD: 'secret', PATH: '/usr/bin' });
    }
  });

  it.each([[['--db-push']], [['--functions-deploy']], [['--deploy']], [['--anything']]])(
    'rejects an unknown argument: %j',
    argv => {
      const { approvalsPath, run } = setup();
      writeFileSync(approvalsPath, block('ACTIVE'));
      expect(run(argv).code).toBe(2);
    }
  );

  it('treats a failing query as could-not-decide', () => {
    const { approvalsPath } = setup();
    writeFileSync(approvalsPath, block('ACTIVE'));
    const failing = (name: string, args: string[]) => {
      if (name === 'git') return args[0] === 'show' ? block('ACTIVE') : '';
      throw new Error('psql: connection refused');
    };
    const options = { approvalsPath, argv: [], env, command: failing };
    expect(runTripwire(options).code).toBe(2);
  });
});

describe('unappliedMigrations (MYK9-1527)', () => {
  const files = ['001_old.sql', '20261029043900_a.sql', '20261030174300_b.sql', 'README.md'];

  it('passes when every timestamped migration is applied', () => {
    expect(unappliedMigrations(files, ['20261029043900', '20261030174300'])).toEqual([]);
  });

  it('names the one that is missing', () => {
    expect(unappliedMigrations(files, ['20261029043900'])).toEqual(['20261030174300']);
  });

  it('ignores the pre-2026 NNN_ files and non-migration files', () => {
    expect(unappliedMigrations(files, [])).toEqual(['20261029043900', '20261030174300']);
  });
});

describe('runTripwire migration check (MYK9-1527)', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });
  const MAIN_FILES = '20261029043900_a.sql\n20261030174300_b.sql\n';

  function run(applied: string | Error, argv: string[] = []) {
    const dir = mkdtempSync(join(tmpdir(), 'tripwire-'));
    dirs.push(dir);
    const approvalsPath = join(dir, 'standing-approvals.md');
    writeFileSync(approvalsPath, block('ACTIVE'));
    const command = (name: string, args: string[]): string => {
      if (name === 'git' && args[0] === 'fetch') return '';
      if (name === 'git' && args[0] === 'show') return block('ACTIVE');
      if (name === 'git' && args[0] === 'ls-tree') return MAIN_FILES;
      if (name === 'git' && args[0] === 'branch') return 'claude/x\n';
      if (name === 'git' && args[0] === 'diff') return '';
      const sql = args[args.length - 1] ?? '';
      if (sql.includes('schema_migrations')) {
        if (applied instanceof Error) throw applied;
        return applied;
      }
      if (sql.includes('platform_settings')) return 'f\n';
      if (sql.includes('public.clubs')) return `${CLUB_A}\n${CLUB_B}\n`;
      throw new Error(`unexpected command ${name} ${args.join(' ')}`);
    };
    return runTripwire({ approvalsPath, argv, env: { PGPASSWORD: 'secret' }, command });
  }

  it('passes when every migration on main is applied', () => {
    expect(run('20261029043900\n20261030174300\n').code).toBe(0);
  });

  it('refuses by default, naming the unapplied version', () => {
    expect(run('20261029043900\n')).toEqual({
      code: 1,
      reason: expect.stringContaining('20261030174300'),
    });
  });

  it('cannot decide when schema_migrations is unreadable', () => {
    expect(run(new Error('psql: connection refused')).code).toBe(2);
  });

  it('does not look at migrations under --merge', () => {
    expect(run('20261029043900\n', ['--merge']).code).toBe(0);
  });

  it('under --merge, an unreadable schema_migrations is not consulted', () => {
    expect(run(new Error('psql: connection refused'), ['--merge']).code).toBe(0);
  });
});

describe('runCommand', () => {
  it('gives up on a stalled command instead of hanging', () => {
    const started = Date.now();
    expect(() => runCommand('sleep', ['5'], process.env, 200)).toThrow();
    expect(Date.now() - started).toBeLessThan(3000);
  });
});

describe('addedMigrationVersions (MYK9-2662)', () => {
  it('returns the 14-digit versions of added migration files, spaces in the name included', () => {
    expect(
      addedMigrationVersions([
        'supabase/migrations/20261201174500_add thing.sql',
        'supabase/migrations/20261130054300_a.sql',
        'supabase/migrations/20261130054300_a.sql',
      ])
    ).toEqual(['20261130054300', '20261201174500']);
  });

  it.each([
    ['a pre-2026 NNN_ file', 'supabase/migrations/195_old.sql'],
    ['a non-sql file', 'supabase/migrations/20261201174500_a.md'],
    ['a file outside supabase/migrations', 'docs/20261201174500_a.sql'],
    ['a nested directory', 'supabase/migrations/sub dir/20261201174500_a.sql'],
    ['a test under supabase/tests', 'supabase/tests/20261201174500_a.sql'],
  ])('ignores %s', (_label, file) => {
    expect(addedMigrationVersions([file])).toEqual([]);
  });
});

describe('runTripwire --merge migration hold (MYK9-2662)', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });
  const ADDED = 'supabase/migrations/20261201174500_add thing.sql';

  interface World {
    branch?: string;
    diff?: string[];
    prRows?: string[];
    ghFails?: boolean;
  }

  function run(argv: string[], world: World = {}) {
    // The checkout path holds a space, like this repo's own.
    const dir = mkdtempSync(join(tmpdir(), 'tripwire sp '));
    dirs.push(dir);
    const approvalsPath = join(dir, 'standing-approvals.md');
    writeFileSync(approvalsPath, block('ACTIVE'));
    const calls: string[][] = [];
    const command = (name: string, args: string[]): string => {
      calls.push([name, ...args]);
      if (name === 'git' && args[0] === 'fetch') return '';
      if (name === 'git' && args[0] === 'show') return block('ACTIVE');
      if (name === 'git' && args[0] === 'branch') return `${world.branch ?? 'claude/x'}\n`;
      if (name === 'git' && args[0] === 'diff') return (world.diff ?? []).join('\0') + '\0';
      if (name === 'gh') {
        if (world.ghFails) throw new Error('gh: HTTP 404');
        return (world.prRows ?? []).join('\n') + '\n';
      }
      const sql = args[args.length - 1] ?? '';
      if (sql.includes('platform_settings')) return 'f\n';
      if (sql.includes('public.clubs')) return `${CLUB_A}\n${CLUB_B}\n`;
      throw new Error(`unexpected command ${name} ${args.join(' ')}`);
    };
    const result = runTripwire({ approvalsPath, argv, env: { PGPASSWORD: 'secret' }, command });
    return { result, calls };
  }

  it('exits 4 with the message when the branch adds a migration', () => {
    const { result } = run(['--merge'], { diff: [ADDED] });
    expect(result).toEqual({
      code: 4,
      reason: expect.stringContaining(migrationHoldMessage(['20261201174500'])),
    });
    expect(result.reason).toContain(
      'this merge adds migration 20261201174500: every pre-approved Deploy myK9Show waits on supabase db push until it is applied'
    );
  });

  it('exits 0 and still prints the message under --accept-migration-hold', () => {
    const { result } = run(['--merge', '--accept-migration-hold'], { diff: [ADDED] });
    expect(result.code).toBe(0);
    expect(result.reason).toContain(migrationHoldMessage(['20261201174500']));
  });

  it('is unchanged when the branch adds no migration', () => {
    expect(run(['--merge'], { diff: [] }).result).toEqual({
      code: 0,
      reason: 'standing approvals apply',
    });
    expect(run(['--merge', '--accept-migration-hold'], { diff: [] }).result.code).toBe(0);
  });

  it('reads the PR added files with --pr, one page at a time, and keeps only status added', () => {
    const rows = [`added ${ADDED}`, 'modified supabase/migrations/20261001000000_old.sql'];
    const { result, calls } = run(['--merge', '--pr', '4701'], { branch: 'main', prRows: rows });
    expect(result.code).toBe(4);
    const gh = calls.filter(c => c[0] === 'gh');
    expect(gh[0]?.[2]).toBe('repos/rbeezley/myk9-platform/pulls/4701/files?per_page=100&page=1');
    expect(gh[0]).not.toContain('--paginate');
    expect(calls.some(c => c[0] === 'git' && c[1] === 'diff')).toBe(false);
  });

  it('does not hold a PR whose migration files are only modified or removed', () => {
    const rows = ['modified supabase/migrations/20261001000000_old.sql', 'added src/a.ts'];
    expect(run(['--merge', '--pr', '4701'], { branch: 'main', prRows: rows }).result.code).toBe(0);
  });

  it('holds a PR that renames or copies a migration to a new version', () => {
    for (const status of ['renamed', 'copied']) {
      const rows = [`${status} supabase/migrations/20261201174500_retimed.sql`];
      expect(run(['--merge', '--pr', '4701'], { branch: 'main', prRows: rows }).result.code).toBe(
        4
      );
    }
  });

  it('cannot decide when all 30 pages come back full (the list may be truncated)', () => {
    const full = Array.from({ length: 100 }, (_, i) => `added docs/f${i}.md`);
    const { result, calls } = run(['--merge', '--pr', '9'], { prRows: full });
    expect(result.code).toBe(2);
    expect(calls.filter(c => c[0] === 'gh').length).toBe(30);
  });

  it('cannot decide on main without --pr (it cannot see the PR)', () => {
    const { result, calls } = run(['--merge'], { branch: 'main' });
    expect(result.code).toBe(2);
    expect(result.reason).toContain('pass --pr <n>');
    expect(calls.some(c => c[0] === 'git' && c[1] === 'diff')).toBe(false);
  });

  it('cannot decide when the PR files cannot be read', () => {
    expect(run(['--merge', '--pr', '4701'], { ghFails: true }).result.code).toBe(2);
  });

  it.each([
    [['--pr', '4701']],
    [['--accept-migration-hold']],
    [['--merge', '--pr']],
    [['--merge', '--pr', 'abc']],
    [['--merge', '--bogus']],
  ])('rejects bad arguments %j', argv => {
    expect(run(argv).result.code).toBe(2);
  });

  it('leaves the plain deploy tripwire alone: no migration lookup for the change', () => {
    const { result, calls } = run([], { diff: [ADDED] });
    expect(calls.some(c => c[0] === 'gh' || (c[0] === 'git' && c[1] === 'diff'))).toBe(false);
    expect(result.code).not.toBe(4);
  });
});
