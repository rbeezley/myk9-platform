import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, posix } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { liveOnMergeHits } from './live-on-merge.ts';
import { runTripwire } from './prelaunch-tripwire.ts';

const ROOT = join(import.meta.dirname, '..', '..');
const read = (file: string) => readFileSync(join(ROOT, file), 'utf8');
/** A secret that reaches the live database, its export bucket or real inboxes. */
const LIVE_SECRET = /secrets\.[A-Z0-9_]*(SUPABASE|RESEND|MYK9_EXPORT)/;

const liveScheduledWorkflows = readdirSync(join(ROOT, '.github/workflows'))
  .map(name => `.github/workflows/${name}`)
  .filter(file => /^ {2}schedule:/m.test(read(file)) && LIVE_SECRET.test(read(file)));

const isFile = (path: string) => existsSync(path) && statSync(path).isFile();

/** Every repo file a live job runs: its local actions, the scripts it names, and their imports. */
function filesRunBy(workflow: string): string[] {
  const text = read(workflow);
  const queue = [...text.matchAll(/scripts\/[\w./-]+\.ts/g)].map(m => m[0]);
  const seen = new Set<string>();
  while (queue.length) {
    // Imports here are written with and without an extension.
    const named = queue.pop() ?? '';
    const file = [named, `${named}.ts`, `${named}/index.ts`].find(f => isFile(join(ROOT, f)));
    if (!file || seen.has(file)) continue;
    seen.add(file);
    for (const m of read(file).matchAll(/(?:from|import\()\s*'(\.{1,2}\/[^']+)'/g))
      queue.push(posix.join(dirname(file), m[1] ?? ''));
  }
  const actions = [...text.matchAll(/uses: \.\/(\.github\/actions\/[\w-]+)/g)].map(
    m => `${m[1]}/action.yml`
  );
  return [workflow, ...actions, ...seen];
}

describe('the live-on-merge list (MYK9-3655)', () => {
  it('finds the scheduled jobs that hold live secrets', () => {
    expect(liveScheduledWorkflows).toContain('.github/workflows/support-triage.yml');
    expect(liveScheduledWorkflows).toContain('.github/workflows/independent-database-exports.yml');
    // The import walk reaches the one shared function file the support bot pulls in.
    expect(filesRunBy('.github/workflows/support-triage.yml')).toContain(
      'supabase/functions/_shared/askq/supportPaymentPolicy.ts'
    );
  });

  it.each(liveScheduledWorkflows)('covers every file %s runs', workflow => {
    const files = filesRunBy(workflow);
    expect(files.filter(f => liveOnMergeHits([f]).length === 0)).toEqual([]);
  });

  // A `pnpm <script>` line would run whatever package.json says, which this list cannot see.
  it.each(liveScheduledWorkflows)('%s names its commands itself', workflow => {
    const text = [workflow, ...filesRunBy(workflow).filter(f => f.endsWith('action.yml'))]
      .map(read)
      .join('\n');
    const viaPackageJson = /\bpnpm (?:run |-w |--filter \S+ )?(?!exec\b|install\b)[a-z][\w:-]*/g;
    const commandLines = text.split('\n').filter(line => !line.trim().startsWith('#'));
    expect(commandLines.join('\n').match(viaPackageJson)).toBeNull();
  });

  it('leaves ordinary app, function and migration files alone', () => {
    expect(
      liveOnMergeHits([
        'apps/myk9show/src/App.tsx',
        'supabase/functions/stripe-webhook/index.ts',
        'supabase/migrations/20261201174500_a.sql',
        '.github/workflows/ci.yml',
      ])
    ).toEqual([]);
  });
});

describe('runTripwire after launch (status: LAUNCHED)', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });
  const approvalsBlock = (status: string) =>
    `\`\`\`standing-approvals\nstatus: ${status}\ntest-clubs:\n\`\`\`\n`;

  function run(
    argv: string[],
    world: { rows?: string[]; local?: string; main?: string; ghFails?: boolean } = {}
  ) {
    const dir = mkdtempSync(join(tmpdir(), 'tripwire-'));
    dirs.push(dir);
    const approvalsPath = join(dir, 'standing-approvals.md');
    writeFileSync(approvalsPath, approvalsBlock(world.local ?? 'LAUNCHED'));
    const command = (name: string, args: string[]): string => {
      if (name === 'git' && args[0] === 'fetch') return '';
      if (name === 'git' && args[0] === 'show') return approvalsBlock(world.main ?? 'LAUNCHED');
      if (name === 'gh' && !world.ghFails) return (world.rows ?? []).join('\n') + '\n';
      throw new Error(`unexpected command ${name} ${args.join(' ')}`);
    };
    // No PGPASSWORD: after launch the database is not consulted at all.
    return runTripwire({ approvalsPath, argv, env: {}, command });
  }

  it('refuses every deploy', () => {
    expect(run([])).toEqual({ code: 1, reason: expect.stringContaining("owner's OK") });
  });

  it('passes a merge whatever clubs or Stripe mode exist', () => {
    expect(run(['--merge', '--pr', '7'], { rows: ['modified apps/a.ts\t'] }).code).toBe(0);
  });

  it.each([
    'modified scripts/backup/export.ts\t',
    'removed .github/workflows/support-triage.yml\t',
    'renamed scripts/qa/moved.ts\tscripts/support-triage/run.ts',
  ])('refuses a merge that is live on merge: %s', row => {
    expect(run(['--merge', '--pr', '7'], { rows: [row] })).toEqual({
      code: 1,
      reason: expect.stringContaining('live as soon as it merges'),
    });
  });

  it('keeps the migration hold', () => {
    const rows = ['added supabase/migrations/20261201174500_a.sql\t'];
    expect(run(['--merge', '--pr', '7'], { rows }).code).toBe(4);
    expect(run(['--merge', '--pr', '7', '--accept-migration-hold'], { rows }).code).toBe(0);
  });

  it('cannot decide without --pr or without the file list', () => {
    expect(run(['--merge']).code).toBe(2);
    expect(run(['--merge', '--pr', '7'], { ghFails: true }).code).toBe(2);
  });

  it.each([
    ['ACTIVE', 'LAUNCHED'],
    ['LAUNCHED', 'ACTIVE'],
  ])('cannot decide when the checkout says %s and main says %s', (local, main) => {
    for (const argv of [[], ['--merge', '--pr', '7']])
      expect(run(argv, { local, main })).toEqual({
        code: 2,
        reason: expect.stringContaining('origin/main says'),
      });
  });

  it('lets OFF on either side win', () => {
    expect(run([], { local: 'OFF' }).reason).toContain('OFF');
    expect(run(['--merge', '--pr', '7'], { main: 'OFF' }).reason).toContain('OFF');
  });
});
