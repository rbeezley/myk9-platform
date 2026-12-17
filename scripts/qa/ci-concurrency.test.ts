import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * MYK9-3175: `main` pushes share one group (the ref) with cancellation off, so
 * the running run finishes and only the newest queued run waits; the older
 * queued runs are replaced. That cuts the full-suite re-run per merge. The
 * history below is why cancellation stays off.
 *
 * `cancel-in-progress: true` on a ref-keyed group cancelled 25 of 30
 * consecutive `main` runs on 2026-09-06/07: merges landed faster than the
 * push-only coverage job finished, so `main` never carried a completed
 * verdict. Turning cancellation off is not enough: GitHub keeps ONE queued
 * run per group, so a third merge still replaces the second's pending run
 * (Codex review of #2110). That per-SHA group was replaced by MYK9-3175, which
 * accepts that a replaced queued run gets no verdict. PR runs keep the per-ref
 * group and are superseded on push.
 *
 * Merge-queue runs (MYK9-2239) are treated like `main` runs: cancelling one
 * would leave the queued PR without a verdict. The event name is part of the
 * key, so the queue run and the later `main` push run for the same SHA never
 * share a group (the push run's Queue verdict job waits on the queue run).
 */
const ci = readFileSync(resolve(import.meta.dirname, '../../.github/workflows/ci.yml'), 'utf8');

describe('CI concurrency', () => {
  const block = ci.match(/^concurrency:\n((?:  .*\n)+)/m)?.[1] ?? '';

  it('keys merge-queue runs by event and SHA, and lets main pushes share one never-cancelling group', () => {
    expect(block).toContain(
      "group: ${{ github.workflow }}-${{ github.event_name == 'merge_group' && format('{0}-{1}', github.event_name, github.sha) || github.ref == 'refs/heads/main' && github.run_attempt > 1 && format('rerun-{0}-{1}', github.run_id, github.run_attempt) || github.ref }}"
    );
    expect(block).toContain(
      "cancel-in-progress: ${{ github.ref != 'refs/heads/main' && github.event_name != 'merge_group' }}"
    );
  });

  it('gives a manual re-run of a main run its own group so it cannot replace the newest queued run', () => {
    expect(block).toContain(
      "github.ref == 'refs/heads/main' && github.run_attempt > 1 && format('rerun-{0}-{1}', github.run_id, github.run_attempt)"
    );
  });

  it('still keys PR runs by ref (positive control that the expression has both arms)', () => {
    expect(block).toMatch(/\|\| github\.ref \}\}/);
  });
});

/**
 * MYK9-2588: a `main` push run skips its jobs when a PR run passed on the same
 * tree. The PR run records the tree; the push run's Queue verdict job reads
 * it. A recorder on a push run, or a verdict job still gated on the merge
 * queue variable, would silently turn the whole mechanism off (or worse, make
 * a push run vouch for other commits).
 */
describe('CI tested-tree wiring', () => {
  const jobBlock = (id: string): string =>
    ci.match(new RegExp(`^  ${id}:\\n((?:    .*\\n|\\s*\\n)+)`, 'm'))?.[0] ?? '';

  it('records the tested tree on pull_request runs only, as the last step of Smoke scope', () => {
    const scope = jobBlock('smoke-scope');
    expect(scope).toContain('name: Record the tested tree');
    const step = scope.slice(scope.indexOf('      - name: Record the tested tree'));
    expect(step).toContain("if: github.event_name == 'pull_request'");
    expect(step).toContain("::notice title=ci-tested-tree::tree=$(git rev-parse 'HEAD^{tree}')");
    expect(step).toContain('smoke_run=${SMOKE_RUN} smoke_reason=${SMOKE_REASON}');
    // last step: nothing after it in the job
    expect(step.match(/^ {6}- /gm)).toHaveLength(1);
    expect(ci.match(/title=ci-tested-tree/g)).toHaveLength(1);
  });

  it('runs Queue verdict on every main push, without the merge queue variable', () => {
    const verdict = jobBlock('queue-verdict');
    expect(verdict).toMatch(/^ {4}if: github\.event_name == 'push'$/m);
    expect(verdict).toMatch(/^ {4}permissions:\n(?: {6}\w+: read\n)+/m);
    for (const scope of ['actions', 'checks', 'contents', 'pull-requests']) {
      expect(verdict).toContain(`${scope}: read`);
    }
  });

  it('runs the tree step unless the queue step already answered true', () => {
    const verdict = jobBlock('queue-verdict');
    expect(verdict).toContain('bash scripts/qa/ci-tree-verdict.sh');
    expect(verdict).toContain("if: steps.queue.outputs.tested != 'true'");
    expect(verdict).toContain("if: vars.MERGE_QUEUE_ENABLED == 'true'");
    expect(verdict).toContain('"$QUEUE_TESTED" == "true" || "$TREE_TESTED" == "true"');
    expect(verdict).toContain('tested: ${{ steps.final.outputs.tested }}');
    expect(verdict).toMatch(
      /sparse-checkout: \|\n\s+scripts\/qa\/ci-queue-verdict\.sh\n\s+scripts\/qa\/ci-tree-verdict\.sh/
    );
  });

  it('lets a failed checkout fall through to tested=false instead of failing the job', () => {
    const verdict = jobBlock('queue-verdict');
    expect(verdict).toMatch(/- uses: actions\/checkout@v7\n {8}continue-on-error: true\n/);
  });

  it('gives the tree step no smoke switch: a switched-off smoke job never counts', () => {
    expect(jobBlock('queue-verdict')).not.toContain('SMOKE_CI_ENABLED');
  });

  it('lets a crashing verdict step fall through to tested=false instead of failing the job', () => {
    const verdict = jobBlock('queue-verdict');
    for (const id of ['queue', 'tree']) {
      expect(verdict, id).toMatch(new RegExp(`id: ${id}\\n {8}continue-on-error: true\\n`));
    }
  });

  const script = readFileSync(resolve(import.meta.dirname, 'ci-tree-verdict.sh'), 'utf8');

  it('keeps the only smoke-skip reason the script accepts equal to the one smoke-scope writes', () => {
    const accepted = script.match(/^smoke_ok_reason="(.*)"$/m)?.[1];
    expect(accepted).toBeTruthy();
    const written = [
      ...jobBlock('smoke-scope').matchAll(/echo "reason=(.*?)" >>"\$GITHUB_OUTPUT"/g),
    ].map(m => m[1]);
    // The one "run=false" reason that is not an explicit label override.
    expect(written).toContain(accepted);
    expect(written).toContain('skipped by skip-smoke label');
    expect(accepted).not.toBe('skipped by skip-smoke label');
  });

  it('only hard-codes job names that exist in ci.yml', () => {
    const names = [...ci.matchAll(/^ {4}name: (.*)$/gm)].map(m => m[1]);
    for (const name of [
      'Queue verdict',
      'Smoke scope',
      'Quality Checks',
      'Test',
      'Build',
      'A11y smoke',
      'E2E PR Smoke',
    ]) {
      expect(names, name).toContain(name);
      expect(script, name).toContain(`"${name}"`);
    }
  });
});
