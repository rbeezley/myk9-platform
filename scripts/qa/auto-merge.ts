#!/usr/bin/env -S node --experimental-strip-types --disable-warning=MODULE_TYPELESS_PACKAGE_JSON
/**
 * Arms GitHub auto-merge on an everyday PR (MYK9-3173, owner 2026-12-17).
 *
 * `main` already requires Quality Checks, Test, A11y smoke, E2E PR Smoke and
 * Review gate, and the repo allows auto-merge, so a PR armed here merges the
 * moment the review gate and CI are green on its CURRENT head (a new push moves
 * the head, the gate goes red, and the PR waits again). This script only decides
 * WHICH PRs may be armed; it never merges anything itself.
 *
 * Refused (the PR keeps the manual merge path, tripwire included):
 *   - the base branch is not `main` (only `main` carries the required checks)
 *   - any file is outside the everyday allowlist (docs, app source), or is on a money,
 *     migration, security, authorization, ringside or review-tooling path
 *   - standing approvals are not ACTIVE (the pre-launch switch, read from origin/main)
 *   - the PR is a draft or carries the `no-auto-merge` label
 *
 * `--guard` (run by .github/workflows/auto-merge-guard.yml on every push, label or
 * base change) re-checks an ALREADY armed PR and disarms it when it is no longer
 * eligible or the check cannot decide, so arming once never covers a later push.
 *
 * `--sweep` (run on a push to main that changes standing-approvals.md) disarms every
 * armed PR when the switch is not ACTIVE.
 *
 * Exit 0 armed (or eligible, with --dry-run) · 1 not eligible · 2 could not decide.
 * The live-database half of the tripwire (Stripe mode, unknown clubs) cannot run
 * here, so the launch checklist turns repo auto-merge off before a real club exists.
 */
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { PHONE_WALK_PATHS, walkMatches } from './phone-walk.ts';
import { parseApprovals } from './prelaunch-tripwire.ts';
import { INDEPENDENT_PATTERNS } from './review-tier.ts';

const REPO = 'rbeezley/myk9-platform';
export const HOLD_LABEL = 'no-auto-merge';

/**
 * Fail closed: only plainly everyday surfaces can be armed, the same list an agent
 * may override on its own (agent-override-scope.ts). A keyword denylist over all app
 * source never converged (Codex rounds 1-2 each found more sensitive paths), so widen
 * this list folder by folder, by owner decision, never by keyword.
 */
const EVERYDAY_PATTERNS: readonly RegExp[] = [
  /^docs\/user-guides\//,
  /^apps\/[^/]+\/src\/(styles|assets)\//,
  /^apps\/[^/]+\/public\//,
];

export interface PrFacts {
  draft: boolean;
  labels: readonly string[];
  files: readonly string[];
  approvalsActive: boolean;
  baseRef: string;
}

/** Files that keep a PR off auto-merge: anything outside the allowlist, or on a guardrail or ringside path. */
export function excludedFiles(files: readonly string[]): string[] {
  const ringside = new Set(walkMatches(files, PHONE_WALK_PATHS));
  return files.filter(
    f =>
      !EVERYDAY_PATTERNS.some(p => p.test(f)) ||
      ringside.has(f) ||
      INDEPENDENT_PATTERNS.some(p => p.test(f))
  );
}

/** A refusal message, or undefined when auto-merge may be armed. */
export function autoMergeRefusal(pr: PrFacts): string | undefined {
  if (!pr.approvalsActive) return 'standing approvals are not ACTIVE; merge by hand';
  if (pr.baseRef !== 'main') return `the base branch is ${pr.baseRef}, not main`;
  if (pr.draft) return 'the PR is a draft';
  if (pr.labels.includes(HOLD_LABEL)) return `the PR carries the ${HOLD_LABEL} label`;
  if (pr.files.length === 0) return 'the PR has no changed files';
  const hits = excludedFiles(pr.files);
  if (hits.length > 0) {
    return `only user guides, styles, assets and public files can auto-merge; money, migration, security, authorization, ringside and review-tooling paths keep the manual merge path (${hits.slice(0, 5).join(', ')})`;
  }
  return undefined;
}

type Gh = (args: string[]) => string;
const gh: Gh = args => execFileSync('gh', args, { encoding: 'utf8', timeout: 60_000 });

export interface PrState extends PrFacts {
  /** True when GitHub auto-merge is currently armed on the PR. */
  armed: boolean;
  nodeId: string;
}

export function readPrFacts(pr: number, run: Gh, approvalsMarkdown: string): PrState | string {
  const approvals = parseApprovals(approvalsMarkdown);
  if (!approvals) return 'standing-approvals block is missing or malformed';
  const view = JSON.parse(run(['api', `repos/${REPO}/pulls/${pr}`])) as {
    draft: boolean;
    state: string;
    node_id: string;
    base: { ref: string };
    auto_merge: unknown;
    labels: { name: string }[];
    changed_files: number;
  };
  if (view.state !== 'open') return `PR ${pr} is not open`;
  const files: string[] = [];
  let records = 0;
  for (let page = 1; ; page++) {
    const batch = JSON.parse(
      run(['api', `repos/${REPO}/pulls/${pr}/files?per_page=100&page=${page}`])
    ) as { filename: string; previous_filename?: string }[];
    records += batch.length;
    for (const f of batch)
      files.push(f.filename, ...(f.previous_filename ? [f.previous_filename] : []));
    if (batch.length < 100) break;
  }
  // Count records, not paths: a rename lists two paths for one record.
  if (records !== view.changed_files) return 'could not list every changed file';
  return {
    draft: view.draft,
    labels: view.labels.map(l => l.name),
    files,
    approvalsActive: approvals.active,
    baseRef: view.base.ref,
    armed: view.auto_merge !== null && view.auto_merge !== undefined,
    nodeId: view.node_id,
  };
}

export function armMutation(nodeId: string): string {
  return `mutation { enablePullRequestAutoMerge(input: {pullRequestId: "${nodeId}", mergeMethod: SQUASH}) { clientMutationId } }`;
}

/** GitHub's documented GraphQL mutation; cloud sessions refuse GraphQL, so fall back to the REST route they offer. */
function arm(pr: number, run: Gh = gh): void {
  const nodeId = (JSON.parse(run(['api', `repos/${REPO}/pulls/${pr}`])) as { node_id: string })
    .node_id;
  try {
    run(['api', 'graphql', '-f', `query=${armMutation(nodeId)}`]);
  } catch {
    run([
      'api',
      '-X',
      'PUT',
      `repos/${REPO}/pulls/${pr}/ccr/auto_merge`,
      '-f',
      'merge_method=squash',
    ]);
  }
  const after = JSON.parse(run(['api', `repos/${REPO}/pulls/${pr}`])) as { auto_merge: unknown };
  if (!after.auto_merge) throw new Error('GitHub did not report auto-merge as armed');
}

function disarm(nodeId: string): void {
  gh([
    'api',
    'graphql',
    '-f',
    `query=mutation { disablePullRequestAutoMerge(input: {pullRequestId: "${nodeId}"}) { clientMutationId } }`,
  ]);
}

/** Re-check an armed PR after any push, label or base change; disarm it when it no longer qualifies. */
function guardUnchecked(pr: number): number {
  execFileSync('git', ['fetch', '--quiet', 'origin', 'main'], { timeout: 60_000 });
  const markdown = execFileSync('git', ['show', 'origin/main:docs/agents/standing-approvals.md'], {
    encoding: 'utf8',
    timeout: 30_000,
  });
  const state = readPrFacts(pr, gh, markdown);
  if (typeof state === 'string') {
    // Cannot decide: if the PR is armed we cannot tell, so fail closed.
    const raw = JSON.parse(gh(['api', `repos/${REPO}/pulls/${pr}`])) as {
      node_id: string;
      auto_merge: unknown;
    };
    if (raw.auto_merge) {
      disarm(raw.node_id);
      console.log(`auto-merge guard: disarmed PR ${pr}: cannot decide (${state})`);
    }
    return state.startsWith('PR ') ? 0 : 2;
  }
  if (!state.armed) return 0;
  const refusal = autoMergeRefusal(state);
  if (refusal) {
    disarm(state.nodeId);
    console.log(`auto-merge guard: disarmed PR ${pr}: ${refusal}`);
  }
  return 0;
}

/** Fail closed: any thrown error while re-checking an armed PR disarms it. */
function guard(pr: number): number {
  try {
    return guardUnchecked(pr);
  } catch (error) {
    console.error(`auto-merge guard: ${error instanceof Error ? error.message : error}`);
    try {
      const raw = JSON.parse(gh(['api', `repos/${REPO}/pulls/${pr}`])) as {
        node_id: string;
        auto_merge: unknown;
      };
      if (raw.auto_merge) disarm(raw.node_id);
    } catch (second) {
      console.error(
        `auto-merge guard: could not disarm: ${second instanceof Error ? second.message : second}`
      );
    }
    return 2;
  }
}

/** Every open PR, all pages. */
function openPulls(run: Gh = gh): { node_id: string; number: number; auto_merge: unknown }[] {
  const all: { node_id: string; number: number; auto_merge: unknown }[] = [];
  for (let page = 1; ; page++) {
    const batch = JSON.parse(
      run(['api', `repos/${REPO}/pulls?state=open&per_page=100&page=${page}`])
    ) as { node_id: string; number: number; auto_merge: unknown }[];
    all.push(...batch);
    if (batch.length < 100) return all;
  }
}

/**
 * When standing approvals are not ACTIVE on main, disarm every armed open PR. One failed
 * disarm never stops the rest; the run still fails so the owner sees it.
 */
export function sweepArmed(
  open: readonly { node_id: string; number: number; auto_merge: unknown }[],
  disarmOne: (nodeId: string) => void
): number {
  let failed = 0;
  for (const pr of open.filter(p => p.auto_merge)) {
    try {
      disarmOne(pr.node_id);
      console.log(`auto-merge sweep: disarmed PR ${pr.number}: standing approvals are not ACTIVE`);
    } catch (error) {
      failed++;
      console.error(`auto-merge sweep: could not disarm PR ${pr.number}: ${error}`);
    }
  }
  return failed === 0 ? 0 : 2;
}

function sweep(): number {
  const markdown = execFileSync('git', ['show', 'origin/main:docs/agents/standing-approvals.md'], {
    encoding: 'utf8',
    timeout: 30_000,
  });
  if (parseApprovals(markdown)?.active) return 0;
  return sweepArmed(openPulls(), disarm);
}

function main(argv: string[]): number {
  if (argv.includes('--sweep')) {
    try {
      execFileSync('git', ['fetch', '--quiet', 'origin', 'main'], { timeout: 60_000 });
      return sweep();
    } catch (error) {
      console.error(`auto-merge sweep: ${error instanceof Error ? error.message : error}`);
      return 2;
    }
  }
  const prIndex = argv.indexOf('--pr');
  const pr = Number(argv[prIndex + 1]);
  if (prIndex < 0 || !Number.isInteger(pr) || pr <= 0) {
    console.error('usage: pnpm qa:auto-merge --pr <n> [--dry-run | --guard] | --sweep');
    return 2;
  }
  try {
    if (argv.includes('--guard')) return guard(pr);
    execFileSync('git', ['fetch', '--quiet', 'origin', 'main'], { timeout: 60_000 });
    const markdown = execFileSync(
      'git',
      ['show', 'origin/main:docs/agents/standing-approvals.md'],
      { encoding: 'utf8', timeout: 30_000 }
    );
    const facts = readPrFacts(pr, gh, markdown);
    if (typeof facts === 'string') {
      console.error(`auto-merge: cannot decide: ${facts}`);
      return 2;
    }
    const refusal = autoMergeRefusal(facts);
    if (refusal) {
      console.error(`auto-merge: not armed: ${refusal}`);
      return 1;
    }
    if (argv.includes('--dry-run')) {
      console.log(`auto-merge: PR ${pr} is eligible (dry run, nothing armed)`);
      return 0;
    }
    arm(pr);
    console.log(`auto-merge: armed on PR ${pr}; it merges when the review gate and CI are green`);
    return 0;
  } catch (error) {
    console.error(`auto-merge: cannot decide: ${error instanceof Error ? error.message : error}`);
    return 2;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  process.exit(main(process.argv.slice(2)));
}
