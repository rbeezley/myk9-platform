import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

/**
 * `scripts/qa/supabase-types-drift.sh` is the report-only check MYK9-488 added
 * after MYK9-484 found the committed Supabase types 28 objects behind the
 * applied schema. These tests run the real script against fixture files
 * (`--generated` stands in for `supabase gen types`, which needs Docker), so a
 * drift shows up BY NAME and the exit-code contract holds:
 *
 *   0 no drift · 1 drift (the workflow step carries continue-on-error) ·
 *   2 could not compare, which is not a verdict.
 *
 * The workflow assertions at the bottom pin the two properties that make the
 * job safe to leave unrequired: the drift step never fails the run, and the
 * job is on the gating evaluator's informational list.
 */
const SCRIPT = resolve(import.meta.dirname, 'supabase-types-drift.sh');
const REPO_ROOT = resolve(import.meta.dirname, '../..');

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function types(objects: {
  tables?: Record<string, string>;
  functions?: Record<string, string>;
  postgrestVersion?: string;
  /** `--db-url` has no project context and may emit no platform block at all. */
  omitPlatformBlock?: boolean;
}): string {
  const block = (section: string, entries: Record<string, string> | undefined) =>
    Object.entries(entries ?? {})
      .map(([name, body]) => `      ${name}: {\n        ${body}\n      }`)
      .join('\n');
  const platform = objects.omitPlatformBlock
    ? []
    : [
        '  __InternalSupabase: {',
        `    PostgrestVersion: "${objects.postgrestVersion ?? '14.5'}"`,
        '  }',
      ];
  return [
    'export type Database = {',
    ...platform,
    '  public: {',
    '    Tables: {',
    block('Tables', objects.tables),
    '    }',
    '    Functions: {',
    block('Functions', objects.functions),
    '    }',
    '  }',
    '}',
    '',
  ].join('\n');
}

function run(committed: string, generated: string) {
  const dir = mkdtempSync(join(tmpdir(), 'types-drift-'));
  dirs.push(dir);
  const committedPath = join(dir, 'committed.ts');
  const generatedPath = join(dir, 'generated.ts');
  const summaryPath = join(dir, 'summary.md');
  writeFileSync(committedPath, committed);
  writeFileSync(generatedPath, generated);
  const args = [
    SCRIPT,
    '--committed',
    committedPath,
    '--generated',
    generatedPath,
    '--summary',
    summaryPath,
  ];
  try {
    const stdout = execFileSync('bash', args, { encoding: 'utf8', stdio: 'pipe' });
    return { status: 0, stdout, summary: readFileSync(summaryPath, 'utf8') };
  } catch (error) {
    const failure = error as { status: number; stdout: string; stderr: string };
    let summary = '';
    try {
      summary = readFileSync(summaryPath, 'utf8');
    } catch {
      summary = '';
    }
    return { status: failure.status, stdout: failure.stdout, stderr: failure.stderr, summary };
  }
}

describe('supabase-types-drift.sh', () => {
  const entries = 'Row: { id: string }';

  it('exits 0 and reports no drift when only PostgrestVersion differs', () => {
    const committed = types({ tables: { entries }, postgrestVersion: '14.1' });
    const generated = types({ tables: { entries }, postgrestVersion: '14.5' });
    const result = run(committed, generated);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('**No drift.**');
    expect(result.summary).toContain('**No drift.**');
    expect(result.stdout).not.toContain('::warning');
  });

  it('reports no drift when the generator emits no platform block at all', () => {
    // MYK9-493: filtering only the `PostgrestVersion:` line left the block's two
    // brace lines behind, so a `--db-url` run that omits the block entirely
    // reported drift that regenerating could never clear.
    const committed = types({ tables: { entries } });
    const generated = types({ tables: { entries }, omitPlatformBlock: true });
    expect(generated).not.toContain('__InternalSupabase');
    const result = run(committed, generated);
    expect(result.status).toBe(0);
    expect(result.summary).toContain('**No drift.**');
  });

  it('ignores the generator churn a --db-url run actually produced', () => {
    // The exact residue from PR #2197's own CI run: `--project-id` emits a
    // two-line comment documenting the PostgrestVersion client option (it only
    // does so when it knows that version) and differs in trailing newlines.
    // Both track how the generator was invoked, not the schema.
    const generated = types({ tables: { entries }, omitPlatformBlock: true });
    const committed = generated
      .replace(
        'export type Database = {',
        [
          '// Allows to automatically instantiate createClient with right options',
          "// instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)",
          'export type Database = {',
        ].join('\n')
      )
      .concat('\n\n');
    expect(committed).not.toBe(generated);
    const result = run(committed, generated);
    expect(result.status).toBe(0);
    expect(result.summary).toContain('**No drift.**');
  });

  it('prints the actual diff, so a drift with no object change is still diagnosable', () => {
    const committed = types({
      tables: { entries: 'Row: { id: string; judge_name: string | null }' },
    });
    const generated = types({ tables: { entries: 'Row: { id: string }' } });
    const result = run(committed, generated);
    expect(result.status).toBe(1);
    expect(result.summary).toContain('<details><summary>Diff (committed → applied');
    expect(result.summary).toContain('```diff');
    // The removed column is visible as a diff line, not just a line count.
    expect(result.summary).toMatch(/^-.*judge_name/m);
  });

  it('truncates a large diff and says so', () => {
    const many = Object.fromEntries(
      Array.from({ length: 40 }, (_, i) => [`t${i}`, 'Row: { id: string }'])
    );
    const committed = types({ tables: many });
    const generated = types({ tables: {} });
    const dir = mkdtempSync(join(tmpdir(), 'types-drift-cap-'));
    dirs.push(dir);
    const committedPath = join(dir, 'committed.ts');
    const generatedPath = join(dir, 'generated.ts');
    const summaryPath = join(dir, 'summary.md');
    writeFileSync(committedPath, committed);
    writeFileSync(generatedPath, generated);
    let summary = '';
    try {
      execFileSync(
        'bash',
        [
          SCRIPT,
          '--committed',
          committedPath,
          '--generated',
          generatedPath,
          '--summary',
          summaryPath,
        ],
        {
          encoding: 'utf8',
          stdio: 'pipe',
          env: { ...process.env, MYK9_TYPES_DRIFT_DIFF_LINES: '10' },
        }
      );
    } catch {
      summary = readFileSync(summaryPath, 'utf8');
    }
    expect(summary).toContain('… truncated at 10 lines');
    const fenced = summary.split('```diff')[1]?.split('```')[0] ?? '';
    expect(fenced.trim().split('\n').length).toBeLessThanOrEqual(11);
  });

  it('names a live object the committed file lacks, and a committed object the database lacks', () => {
    const committed = types({
      tables: { entries, sport_class_rules: entries },
      functions: { get_show_judges: 'Args: { p_show_id: string }' },
    });
    const generated = types({
      tables: { entries, show_officials: entries },
      functions: {
        get_show_judges: 'Args: { p_show_id: string }',
        trial_secretary_show_ids: 'Args: Record<PropertyKey, never>',
      },
    });
    const result = run(committed, generated);
    expect(result.status).toBe(1);
    expect(result.summary).toContain(
      '- **Live but not committed (2):** `public.Functions.trial_secretary_show_ids`, `public.Tables.show_officials`'
    );
    expect(result.summary).toContain(
      '- **Committed but not live (1):** `public.Tables.sport_class_rules`'
    );
    expect(result.stdout).toMatch(
      /^::warning title=Supabase types drift::2 live object\(s\) not committed, 1 committed object\(s\) not live/m
    );
    expect(result.summary).toContain('pnpm generate-types');
  });

  it('names an argument-less function, which the generator emits on a single line', () => {
    // The real file has `      trial_secretary_show_ids: { Args: never; Returns: string[] }`
    // on one line; a header pattern anchored on `{` at end of line misses it.
    const oneLiner = '      trial_secretary_show_ids: { Args: never; Returns: string[] }';
    const committed = types({ tables: { entries } });
    const generated = committed.replace('    Functions: {\n', `    Functions: {\n${oneLiner}\n`);
    expect(generated).not.toBe(committed);
    const result = run(committed, generated);
    expect(result.status).toBe(1);
    expect(result.summary).toContain(
      '- **Live but not committed (1):** `public.Functions.trial_secretary_show_ids`'
    );
  });

  it('still reports drift inside an existing object when no header changed', () => {
    const committed = types({ tables: { entries: 'Row: { id: string }' } });
    const generated = types({
      tables: { entries: 'Row: { id: string; deleted_at: string | null }' },
    });
    const result = run(committed, generated);
    expect(result.status).toBe(1);
    expect(result.summary).toContain('- **Live but not committed (0):** none');
    expect(result.summary).toContain('No object was added or removed');
  });

  it('generates with the committed schemas only, and the password injected into the URL', () => {
    // `--db-url` emits every schema (storage, graphql_public, …); the committed
    // file was generated with `--project-id`, which is public only. The first
    // run of #2193 reported 22 storage objects as "live but not committed".
    const dir = mkdtempSync(join(tmpdir(), 'types-drift-gen-'));
    dirs.push(dir);
    const committedPath = join(dir, 'committed.ts');
    const calls = join(dir, 'calls.txt');
    writeFileSync(committedPath, types({ tables: { entries } }));
    // Stub `supabase`: record argv, then emit the committed file (no drift).
    writeFileSync(
      join(dir, 'supabase'),
      `#!/usr/bin/env bash\nprintf '%s\\n' "$@" > '${calls}'\ncat '${committedPath}'\n`,
      { mode: 0o755 }
    );
    const stdout = execFileSync('bash', [SCRIPT, '--committed', committedPath], {
      encoding: 'utf8',
      stdio: 'pipe',
      env: {
        ...process.env,
        PATH: `${dir}:${process.env.PATH ?? ''}`,
        MYK9_MIGRATION_DATABASE_URL: 'postgresql://postgres.ref@pooler.example:5432/postgres',
        PGPASSWORD: 'p@ss word',
      },
    });
    expect(stdout).toContain('**No drift.**');
    const argv = readFileSync(calls, 'utf8').split('\n');
    expect(argv.slice(0, 3)).toEqual(['gen', 'types', 'typescript']);
    expect(argv).toContain(
      '--remote=postgresql://postgres.ref:p%40ss%20word@pooler.example:5432/postgres'
    );
    expect(argv[argv.indexOf('--schema') + 1]).toBe('public');
  });

  describe('layout-equivalent output (MYK9-950)', { timeout: 60_000 }, () => {
    const real = readFileSync(
      resolve(REPO_ROOT, 'packages/supabase/src/types/database.types.ts'),
      'utf8'
    );
    // Quote every identifier property key, as a newer generator does, and
    // re-indent with four spaces per level.
    const quoteKeys = (text: string) =>
      text.replace(/^(\s*)([A-Za-z_][A-Za-z0-9_]*)(\??):/gm, '$1"$2"$3:');
    const reindent = (text: string) => text.replace(/^( +)/gm, spaces => spaces + spaces);

    it('reports no drift for the real committed file with every key quoted', () => {
      const generated = quoteKeys(real);
      expect(generated).toContain('"graphql_public": {');
      const result = run(real, generated);
      expect(result.status).toBe(0);
      expect(result.summary).toContain('**No drift.**');
      expect(result.stdout).not.toContain('::warning');
    });

    it('reports no drift for quoted keys plus different indentation', () => {
      const result = run(real, reindent(quoteKeys(real)));
      expect(result.status).toBe(0);
      expect(result.summary).toContain('**No drift.**');
    });

    it('still reports a removed table in the real file, by name', () => {
      const generated = quoteKeys(real).replace(/^ *"entries": \{$/m, '    "entries_gone": {');
      expect(generated).not.toBe(quoteKeys(real));
      const result = run(real, generated);
      expect(result.status).toBe(1);
      expect(result.summary).toContain('`public.Tables.entries`');
      expect(result.summary).toContain('`public.Tables.entries_gone`');
    });

    it('still reports an added column in quoted output', () => {
      const generated = quoteKeys(real).replace(
        /^( *)"Row": \{$/m,
        '$1"Row": {\n$1  "mystery_col": string'
      );
      const result = run(real, generated);
      expect(result.status).toBe(1);
      expect(result.summary).toMatch(/^\+.*mystery_col/m);
    });

    it('still reports changed nullability in quoted output', () => {
      const generated = quoteKeys(real).replace(/^( *"id": string)$/m, '$1 | null');
      expect(generated).not.toBe(quoteKeys(real));
      const result = run(real, generated);
      expect(result.status).toBe(1);
      expect(result.summary).toMatch(/^\+.*id: string \| null/m);
    });
  });

  it('reports no drift when one side wraps an object across lines and the other keeps it on one', () => {
    // Prettier keeps an object multi-line when its source had a newline after
    // `{`, so the same type read as changed lines until objects were collapsed.
    const committed = types({
      functions: { graphql: 'Args: {\n          query: string\n        }' },
    });
    const generated = types({ functions: { graphql: 'Args: { query: string }' } });
    expect(committed).not.toBe(generated);
    const result = run(committed, generated);
    expect(result.status).toBe(0);
    expect(result.summary).toContain('**No drift.**');
  });

  it('reports drift when only the spacing inside an enum string literal changes', () => {
    const committed = types({ tables: { entries: 'Row: { status: "not  ready" | "done" }' } });
    const generated = types({ tables: { entries: 'Row: { status: "not ready" | "done" }' } });
    const result = run(committed, generated);
    expect(result.status).toBe(1);
    expect(result.summary).toMatch(/^-.*not {2}ready/m);
  });

  it('reports drift when only the spacing after an escaped quote in a literal changes', () => {
    const committed = types({
      tables: { entries: 'Row: { status: "say \\"not  ready\\"" | "done" }' },
    });
    const generated = types({
      tables: { entries: 'Row: { status: "say \\"not ready\\"" | "done" }' },
    });
    expect(committed).toContain('\\"not  ready\\"');
    const result = run(committed, generated);
    expect(result.status).toBe(1);
    expect(result.summary).toMatch(/^-.*not {2}ready/m);
  });

  describe('unparseable output is "could not compare", never "no drift"', () => {
    const good = types({ tables: { entries } });

    it('exits 2 for truncated generated output', () => {
      const truncated = good.split('\n').slice(0, 6).join('\n');
      const result = run(good, truncated);
      expect(result.status).toBe(2);
      expect(result.stdout).toContain('::warning title=Supabase types drift::did not run');
    });

    it('exits 2 for generated output with no Database type', () => {
      const result = run(good, 'Error: connection refused\n');
      expect(result.status).toBe(2);
    });

    it('exits 2 for empty generated output', () => {
      expect(run(good, '').status).toBe(2);
    });

    it('exits 2 for an unparseable committed file', () => {
      expect(run('not a types file\n', good).status).toBe(2);
    });
  });

  it('exits 2, not 1, when it has nothing to compare', () => {
    let status = 0;
    let stdout = '';
    try {
      execFileSync('bash', [SCRIPT, '--committed', join(tmpdir(), 'missing.ts')], {
        encoding: 'utf8',
        stdio: 'pipe',
      });
    } catch (error) {
      ({ status, stdout } = error as { status: number; stdout: string });
    }
    expect(status).toBe(2);
    expect(stdout).toContain('::warning title=Supabase types drift::did not run');
  });
});

describe('ci.yml wiring', () => {
  const workflow = readFileSync(resolve(REPO_ROOT, '.github/workflows/ci.yml'), 'utf8');
  const lines = workflow.split('\n');

  function stepLines(stepName: string): string[] {
    const start = lines.findIndex(line => line.trimStart() === `- name: ${stepName}`);
    expect(start, `step "${stepName}" not found in ci.yml`).toBeGreaterThan(-1);
    const body: string[] = [];
    for (let i = start + 1; i < lines.length; i += 1) {
      const trimmed = lines[i]?.trimStart() ?? '';
      if (trimmed.startsWith('- name:') || trimmed.startsWith('- uses:')) break;
      body.push(trimmed);
    }
    return body;
  }

  it('runs the drift script with continue-on-error so the job never fails the run', () => {
    const body = stepLines('Compare committed types with the applied schema');
    expect(body).toContain('continue-on-error: true');
    expect(body).toContain('run: pnpm qa:types-drift');
    expect(body.some(line => line.startsWith('PGPASSWORD:'))).toBe(true);
    expect(body.some(line => line.startsWith('MYK9_MIGRATION_DATABASE_URL:'))).toBe(true);
  });

  // MYK9-3443: a job that can run unmerged code must not hold the database password.
  it('gives the database password only to main-only jobs in PR and queue workflows', () => {
    const dir = resolve(REPO_ROOT, '.github/workflows');
    const secret = /SUPABASE_DB_PASSWORD|toJSON\(secrets\)|secrets: inherit/;
    const holders: string[] = [];
    for (const file of readdirSync(dir).filter(name => /\.ya?ml$/.test(name))) {
      // Comments may name the secret; only live lines count.
      const text = readFileSync(join(dir, file), 'utf8').replace(/^\s*#.*$/gm, '');
      // The whole `on:` block, so `on: push`, `on: [a, b]`, the list and the
      // mapping forms are all read.
      const triggers = text.match(/^['"]?on['"]?:.*(?:\n(?:[ \t-].*)?)*/m)?.[0];
      expect(triggers, `${file} has no on: block`).toBeDefined();
      const unmerged =
        /\b(pull_request|pull_request_target|merge_group|workflow_run|workflow_call)\b/;
      if (!unmerged.test(triggers ?? '')) continue;
      const [head = '', body = ''] = text.split(/^jobs:\n/m);
      expect(head, `${file} workflow-level env`).not.toMatch(secret);
      for (const job of body.split(/^(?=  [\w-]+:\n)/m)) {
        if (!secret.test(job)) continue;
        const name = `${file}:${job.match(/^  ([\w-]+):/)?.[1]}`;
        holders.push(name);
        expect(job, name).toContain(
          "\n    if: github.event_name == 'push' && github.ref == 'refs/heads/main'\n"
        );
      }
    }
    expect(holders).toEqual(['ci.yml:types-drift']);
  });

  it('runs this contract in Quality Checks', () => {
    expect(stepLines('Supabase types drift contract')).toContain('run: pnpm qa:types-drift:test');
  });

  it('is on the gating evaluator informational list, matching the job name in ci.yml', () => {
    expect(lines).toContain('    name: Supabase types drift (report-only)');
    const evaluator = readFileSync(
      resolve(REPO_ROOT, 'scripts/ci/evaluate-gating-jobs.sh'),
      'utf8'
    );
    const list = evaluator.match(/INFORMATIONAL_JOBS='(\[[\s\S]*?\])'/)?.[1];
    expect(list, 'INFORMATIONAL_JOBS not found').toBeDefined();
    expect(JSON.parse(list ?? '[]')).toContain('Supabase types drift (report-only)');
  });
});
