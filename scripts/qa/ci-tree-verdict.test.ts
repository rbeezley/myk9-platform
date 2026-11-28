import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

/**
 * MYK9-2588: a `main` push run skips its jobs when a PR run already passed on
 * exactly the code the squash commit holds. The one thing that must never
 * happen is a false green: every doubt has to answer `tested=false`. These
 * tests run the real script against a stub `gh` that serves one fixture per
 * endpoint, and assert the exact `tested=` line each case writes.
 */
const SCRIPT = resolve(import.meta.dirname, 'ci-tree-verdict.sh');
const REPO = 'o/r';
const SHA = 'a'.repeat(40);
const TREE = 'b'.repeat(40);
const OTHER_TREE = 'c'.repeat(40);
const HEAD = 'd'.repeat(40);
const RUN = 1001;
const SCOPE_JOB = 5001;

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

interface Reply {
  body?: unknown;
  fail?: boolean;
}
type Replies = Record<string, Reply | undefined>;

interface Job {
  id: number;
  name: string;
  conclusion: string;
}
interface JobsBody {
  total_count: number;
  jobs: Job[];
}

const GREEN_NAMES = ['Smoke scope', 'Quality Checks', 'Test', 'Build', 'SQL tests'];
const SMOKE_SKIPPED = { 'A11y smoke': 'skipped', 'E2E PR Smoke': 'skipped' };
const NO_FRONTEND = 'no frontend/runtime files changed';

function jobsBody(overrides: Partial<Record<string, string>> = {}, total?: number): JobsBody {
  const names = [...GREEN_NAMES, 'Queue verdict', 'A11y smoke', 'E2E PR Smoke'];
  const jobs: Job[] = names.map((name, i) => ({
    id: name === 'Smoke scope' ? SCOPE_JOB : 6000 + i,
    name,
    conclusion: overrides[name] ?? (name === 'Queue verdict' ? 'skipped' : 'success'),
  }));
  return { total_count: total ?? jobs.length, jobs };
}

/** The jobs of a run in which `name` never appeared. */
function withoutJob(name: string): JobsBody {
  const jobs = jobsBody().jobs.filter(j => j.name !== name);
  return { total_count: jobs.length, jobs };
}

/** Gives the Smoke scope job another id, so a second run's annotations differ. */
function renumbered(body: JobsBody, scopeJobId: number): JobsBody {
  return {
    ...body,
    jobs: body.jobs.map(j => (j.name === 'Smoke scope' ? { ...j, id: scopeJobId } : j)),
  };
}

function notice(tree = TREE, smokeRun = 'true', reason = 'frontend/runtime files changed') {
  return [
    {
      title: 'ci-tested-tree',
      message: `tree=${tree} smoke_run=${smokeRun} smoke_reason=${reason}`,
    },
  ];
}

function pr(overrides: Record<string, unknown> = {}) {
  return {
    number: 42,
    merged_at: '2026-11-28T10:00:00Z',
    merge_commit_sha: SHA,
    base: { ref: 'main' },
    head: { sha: HEAD, repo: { full_name: REPO } },
    ...overrides,
  };
}

function runsBody(runs: Array<Record<string, unknown>> = [ciRun(RUN)]) {
  return { workflow_runs: runs };
}

function ciRun(id: number, overrides: Record<string, unknown> = {}) {
  return {
    id,
    path: '.github/workflows/ci.yml',
    head_sha: HEAD,
    pull_requests: [{ number: 42 }],
    status: 'completed',
    conclusion: 'success',
    created_at: `2026-11-28T09:0${id % 10}:00Z`,
    ...overrides,
  };
}

function happy(): Replies {
  return {
    commit: { body: { tree: { sha: TREE } } },
    pulls: { body: [pr()] },
    files: { body: { files: [{ filename: 'apps/myk9show/src/App.tsx' }] } },
    runs: { body: runsBody() },
    jobs: { body: jobsBody() },
    annotations: { body: notice() },
  };
}

function run(replies: Replies, env: Record<string, string> = {}) {
  const bin = mkdtempSync(join(tmpdir(), 'tree-verdict-'));
  dirs.push(bin);
  for (const [name, reply] of Object.entries(replies)) {
    writeFileSync(join(bin, `${name}.json`), JSON.stringify(reply?.body ?? {}));
    if (reply?.fail) writeFileSync(join(bin, `${name}.fail`), '');
  }
  // The stub maps the endpoint to a fixture name. A per-id fixture
  // (jobs-<run id>, annotations-<job id>) wins over the generic one.
  writeFileSync(
    join(bin, 'gh'),
    `#!/usr/bin/env bash
dir="$(dirname "$0")"
url=""
for a in "$@"; do case "$a" in repos/*) url="$a" ;; esac; done
case "$url" in
  */git/commits/*) key=commit ;;
  */commits/*/pulls*) key=pulls ;;
  */commits/*) key=files ;;
  */actions/runs\\?*) key=runs ;;
  */actions/runs/*/jobs*) id="\${url#*actions/runs/}"; id="\${id%%/*}"; key="jobs-$id"; [ -f "$dir/$key.json" ] || key=jobs ;;
  */check-runs/*/annotations*) id="\${url#*check-runs/}"; id="\${id%%/*}"; key="annotations-$id"; [ -f "$dir/$key.json" ] || key=annotations ;;
  *) echo "unexpected gh call: $url" >&2; exit 1 ;;
esac
echo "$*" >>"$dir/argv.log"
if [ -f "$dir/$key.fail" ]; then echo "HTTP 502" >&2; exit 1; fi
jq=""
for ((i=1; i<=$#; i++)); do [ "\${!i}" = "--jq" ] && { j=$((i+1)); jq="\${!j}"; }; done
if [ -n "$jq" ]; then jq -r "$jq" "$dir/$key.json"; else cat "$dir/$key.json"; fi
`
  );
  chmodSync(join(bin, 'gh'), 0o755);
  const out = join(bin, 'github-output');
  writeFileSync(out, '');
  const r = spawnSync('bash', [SCRIPT], {
    encoding: 'utf8',
    env: {
      PATH: `${bin}:${process.env.PATH}`,
      HOME: process.env.HOME,
      GITHUB_OUTPUT: out,
      SMOKE_CI_ENABLED: 'true',
      SHA,
      REPO,
      ...env,
    },
  });
  const argv = readFileSync(join(bin, 'argv.log'), { encoding: 'utf8', flag: 'a+' });
  return { status: r.status, stdout: r.stdout, output: readFileSync(out, 'utf8'), argv };
}

/** The happy-path fixtures with `over` replacing some endpoints; returns the written output. */
function outputWith(over: Replies, env: Record<string, string> = {}): string {
  return run({ ...happy(), ...over }, env).output;
}

const TRUE = 'tested=true\n';
const FALSE = 'tested=false\n';

describe('ci-tree-verdict.sh: may a main push run skip its jobs?', () => {
  it('says true when a green PR run tested exactly this tree', () => {
    const r = run(happy());
    expect(r.output).toBe(TRUE);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain(`PR #42 run ${RUN} tested tree ${TREE}`);
    expect(r.argv).toContain(`event=pull_request&head_sha=${HEAD}`);
  });

  it('says false when the recorded tree differs (another PR merged first)', () => {
    expect(outputWith({ annotations: { body: notice(OTHER_TREE) } })).toBe(FALSE);
  });

  it('says false for a direct push (no PR holds the commit)', () => {
    expect(outputWith({ pulls: { body: [] } })).toBe(FALSE);
  });

  it.each([
    ['a fork PR', pr({ head: { sha: HEAD, repo: { full_name: 'fork/r' } } })],
    ['a PR whose head repository is gone', pr({ head: { sha: HEAD, repo: null } })],
    ['a PR whose merge commit is another SHA', pr({ merge_commit_sha: 'e'.repeat(40) })],
    ['a PR that is not merged', pr({ merged_at: null })],
    ['a PR that did not target main', pr({ base: { ref: 'release' } })],
  ])('says false for %s', (_label, shape) => {
    expect(outputWith({ pulls: { body: [shape] } })).toBe(FALSE);
  });

  it('says false when two PRs hold the commit', () => {
    expect(outputWith({ pulls: { body: [pr(), pr({ number: 43 })] } })).toBe(FALSE);
  });

  it('says false when the only run belongs to another PR number (same head SHA)', () => {
    const other = runsBody([ciRun(RUN, { pull_requests: [{ number: 99 }] })]);
    expect(outputWith({ runs: { body: other } })).toBe(FALSE);
  });

  it('says false when the run lists no pull requests', () => {
    const none = runsBody([ciRun(RUN, { pull_requests: [] })]);
    expect(outputWith({ runs: { body: none } })).toBe(FALSE);
    const absent = runsBody([ciRun(RUN, { pull_requests: undefined })]);
    expect(outputWith({ runs: { body: absent } })).toBe(FALSE);
  });

  it('says false when the commit touches supabase/migrations (the guard reads live state)', () => {
    const files = { files: [{ filename: 'supabase/migrations/20261128174500_x.sql' }] };
    const r = run({ ...happy(), files: { body: files } });
    expect(r.output).toBe(FALSE);
    expect(r.stdout).toContain('supabase/migrations');
  });

  it('says false when the changed-file list may be truncated (300 files)', () => {
    const list = (n: number) => ({
      files: Array.from({ length: n }, (_, i) => ({ filename: `docs/f${i}.md` })),
    });
    expect(outputWith({ files: { body: list(300) } })).toBe(FALSE);
    expect(outputWith({ files: { body: list(299) } })).toBe(TRUE);
  });

  it('says false when the changed-file list is missing', () => {
    expect(outputWith({ files: { body: {} } })).toBe(FALSE);
  });

  it('says false when the PR has no CI runs', () => {
    expect(outputWith({ runs: { body: runsBody([]) } })).toBe(FALSE);
  });

  it('says false when the latest run is in progress, ignoring other workflows and heads', () => {
    const runs = runsBody([
      ciRun(1, { conclusion: 'failure' }),
      ciRun(2, { conclusion: 'cancelled' }),
      ciRun(3, { status: 'in_progress', conclusion: null }),
      ciRun(4, { path: '.github/workflows/other.yml' }),
      ciRun(5, { head_sha: 'f'.repeat(40) }),
    ]);
    const r = run({ ...happy(), runs: { body: runs } });
    expect(r.output).toBe(FALSE);
    expect(r.stdout).toContain('not a success');
  });

  it('says false for a draft run (its suite jobs were skipped)', () => {
    const draft = jobsBody({
      'Quality Checks': 'skipped',
      Test: 'skipped',
      Build: 'skipped',
      'SQL tests': 'skipped',
      ...SMOKE_SKIPPED,
    });
    expect(outputWith({ jobs: { body: draft } })).toBe(FALSE);
  });

  it('says false when a job failed', () => {
    expect(outputWith({ jobs: { body: jobsBody({ Build: 'failure' }) } })).toBe(FALSE);
  });

  it('says false when a required job is absent from the run', () => {
    expect(outputWith({ jobs: { body: withoutJob('Test') } })).toBe(FALSE);
  });

  it('says false when a smoke job is absent from the run', () => {
    expect(outputWith({ jobs: { body: withoutJob('A11y smoke') } })).toBe(FALSE);
  });

  it('says false when a smoke job failed', () => {
    expect(outputWith({ jobs: { body: jobsBody({ 'E2E PR Smoke': 'failure' }) } })).toBe(FALSE);
  });

  it('says false when the skip-smoke label skipped the smoke jobs (main never honours it)', () => {
    expect(
      outputWith({
        jobs: { body: jobsBody(SMOKE_SKIPPED) },
        annotations: { body: notice(TREE, 'false', 'skipped by skip-smoke label') },
      })
    ).toBe(FALSE);
  });

  it('says false when smoke was skipped although the run said smoke was needed', () => {
    expect(
      outputWith({
        jobs: { body: jobsBody(SMOKE_SKIPPED) },
        annotations: { body: notice(TREE, 'true', 'frontend/runtime files changed') },
      })
    ).toBe(FALSE);
  });

  it('says true when smoke was legitimately skipped (no frontend files changed)', () => {
    expect(
      outputWith({
        jobs: { body: jobsBody(SMOKE_SKIPPED) },
        annotations: { body: notice(TREE, 'false', NO_FRONTEND) },
      })
    ).toBe(TRUE);
  });

  it.each(['', `${NO_FRONTEND} `, 'something new', 'No frontend/runtime files changed'])(
    'says false when smoke was skipped for the reason "%s", not the exact allowed one',
    reason => {
      expect(
        outputWith({
          jobs: { body: jobsBody(SMOKE_SKIPPED) },
          annotations: { body: notice(TREE, 'false', reason) },
        })
      ).toBe(FALSE);
    }
  );

  it('says false when the tree annotation is missing', () => {
    expect(outputWith({ annotations: { body: [] } })).toBe(FALSE);
  });

  it.each([
    'garbage',
    `tree=${'z'.repeat(40)} smoke_run=true smoke_reason=x`,
    `tree=${TREE.slice(0, 39)} smoke_run=true smoke_reason=x`,
    `tree=${TREE} smoke_run=maybe smoke_reason=x`,
    `tree=${TREE} smoke_run=true`,
  ])('says false when the annotation is malformed: %s', message => {
    expect(outputWith({ annotations: { body: [{ title: 'ci-tested-tree', message }] } })).toBe(
      FALSE
    );
  });

  it('says false when the annotation has another title', () => {
    const wrong = [
      { title: 'something-else', message: `tree=${TREE} smoke_run=true smoke_reason=x` },
    ];
    expect(outputWith({ annotations: { body: wrong } })).toBe(FALSE);
  });

  it('says false when two annotations conflict', () => {
    const both = [...notice(TREE), ...notice(OTHER_TREE)];
    expect(outputWith({ annotations: { body: both } })).toBe(FALSE);
  });

  it('says false when the job list is truncated (total_count exceeds what came back)', () => {
    expect(outputWith({ jobs: { body: jobsBody({}, 150) } })).toBe(FALSE);
  });

  it('says false when the job list has no total_count', () => {
    expect(outputWith({ jobs: { body: { jobs: jobsBody().jobs } } })).toBe(FALSE);
  });

  it('says true when the latest run is green on this tree, whatever older runs did', () => {
    const r = run({
      ...happy(),
      runs: {
        body: runsBody([ciRun(1001), ciRun(1002, { conclusion: 'failure' }), ciRun(1003)]),
      },
    });
    expect(r.output).toBe(TRUE);
    expect(r.stdout).toContain('run 1003');
  });

  it('never falls back to an older green run when the latest run failed', () => {
    const runs = runsBody([ciRun(1001), ciRun(1002, { conclusion: 'failure' })]);
    const r = run({ ...happy(), runs: { body: runs } });
    expect(r.output).toBe(FALSE);
    expect(r.stdout).toContain('run 1002');
  });

  it.each([
    ['in progress', { status: 'in_progress', conclusion: null }],
    ['cancelled', { conclusion: 'cancelled' }],
  ])('never falls back to an older green run when the latest run is %s', (_label, over) => {
    const runs = runsBody([ciRun(1001), ciRun(1002, over)]);
    expect(outputWith({ runs: { body: runs } })).toBe(FALSE);
  });

  it('orders runs by run_number before created_at', () => {
    const runs = runsBody([
      ciRun(1001, { run_number: 7, created_at: '2026-11-28T08:00:00Z' }),
      ciRun(1002, { run_number: 8, created_at: '2026-11-28T07:00:00Z', conclusion: 'failure' }),
    ]);
    expect(outputWith({ runs: { body: runs } })).toBe(FALSE);
  });

  it('does not fall back to an older run whose tree matches when the latest tested another tree', () => {
    const r = run({
      ...happy(),
      runs: { body: runsBody([ciRun(1001), ciRun(2002)]) },
      'annotations-5002': { body: notice(OTHER_TREE) },
      'jobs-2002': { body: renumbered(jobsBody(), 5002) },
    });
    expect(r.output).toBe(FALSE);
    expect(r.stdout).toContain('run 2002 tested tree');
  });

  describe('with the smoke switch (MYK9SHOW_SMOKE_CI_ENABLED)', () => {
    const labelSkipped = {
      jobs: { body: jobsBody(SMOKE_SKIPPED) },
      annotations: { body: notice(TREE, 'false', 'skipped by skip-smoke label') },
    };

    it('accepts a skipped smoke job whatever the reason when the switch is off', () => {
      for (const switchValue of ['', 'false', 'TRUE', '1']) {
        expect(outputWith(labelSkipped, { SMOKE_CI_ENABLED: switchValue }), switchValue).toBe(TRUE);
      }
    });

    it('accepts a skipped smoke job although the run said smoke was needed when the switch is off', () => {
      expect(
        outputWith(
          {
            jobs: { body: jobsBody(SMOKE_SKIPPED) },
            annotations: { body: notice(TREE, 'true', 'frontend/runtime files changed') },
          },
          { SMOKE_CI_ENABLED: 'false' }
        )
      ).toBe(TRUE);
    });

    it('still rejects a failed smoke job when the switch is off', () => {
      const failed = jobsBody({ 'A11y smoke': 'failure', 'E2E PR Smoke': 'skipped' });
      expect(outputWith({ jobs: { body: failed } }, { SMOKE_CI_ENABLED: 'false' })).toBe(FALSE);
      const cancelled = jobsBody({ 'E2E PR Smoke': 'cancelled' });
      expect(outputWith({ jobs: { body: cancelled } }, { SMOKE_CI_ENABLED: 'false' })).toBe(FALSE);
    });

    it('rejects the skip-smoke label when the switch is on', () => {
      expect(outputWith(labelSkipped, { SMOKE_CI_ENABLED: 'true' })).toBe(FALSE);
    });
  });

  it.each(['commit', 'pulls', 'files', 'runs', 'jobs', 'annotations'])(
    'says false (and exits 0) when the %s gh call fails',
    endpoint => {
      const r = run({ ...happy(), [endpoint]: { ...happy()[endpoint], fail: true } });
      expect(r.output).toBe(FALSE);
      expect(r.status).toBe(0);
    }
  );

  it.each(['pulls', 'files', 'runs', 'jobs', 'annotations'])(
    'says false when GitHub returns invalid JSON for %s',
    endpoint => {
      expect(outputWith({ [endpoint]: { body: 'not an array or object' } })).toBe(FALSE);
    }
  );

  it.each([
    ['a short SHA', { SHA: 'abc123' }],
    ['an uppercase SHA', { SHA: 'A'.repeat(40) }],
    ['an empty SHA', { SHA: '' }],
    ['a missing REPO', { REPO: '' }],
  ])('says false for %s without calling GitHub', (_label, env) => {
    const r = run(happy(), env);
    expect(r.output).toBe(FALSE);
    expect(r.argv).toBe('');
  });

  it('says false when the commit tree is not a SHA', () => {
    expect(outputWith({ commit: { body: { tree: { sha: 'nope' } } } })).toBe(FALSE);
  });
});
