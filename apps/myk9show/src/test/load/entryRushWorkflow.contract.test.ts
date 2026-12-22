import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RUSH_STEPS } from './loadEntryRush';
import { PLATFORM_DRAIN_GRACE_MS } from './loadPlatformWindow';
import { RUSH_MAX_CONTEXTS_PER_RUNNER, RUSH_RAMP_MS } from './loadEntryRushScenario';

const workflow = readFileSync(
  resolve(process.cwd(), '../../.github/workflows/entry-rush-rehearsal.yml'),
  'utf8'
);
const show = readFileSync(
  resolve(process.cwd(), '../../.github/workflows/load-rehearsal.yml'),
  'utf8'
);

function job(name: string): string {
  const start = workflow.indexOf(`\n  ${name}:\n`);
  expect(start, `job ${name}`).toBeGreaterThan(-1);
  const rest = workflow.slice(start + 1);
  const next = rest.slice(1).search(/\n {2}[a-z-]+:\n/);
  return next === -1 ? rest : rest.slice(0, next + 1);
}

describe('entry rush workflow', () => {
  it('is manual only', () => {
    expect(workflow).toContain('workflow_dispatch:');
    expect(workflow).not.toMatch(/\b(schedule|push|pull_request):/);
  });

  it('is approved by the same environment and project confirmation as the show-day rehearsal', () => {
    expect(job('prepare')).toContain('environment: load-rehearsal');
    expect(show).toContain('environment: load-rehearsal');
    expect(workflow).toContain('Target confirmation did not match the approved project.');
    expect(workflow).toContain('LOAD_TEST_PROJECT_REF: sojmvhhwsjxmfistvzbe');
  });

  it('shares the show-day concurrency group, so the two never run on the project together', () => {
    const group = (text: string) => /concurrency:\n\s+group: (\S+)/.exec(text)?.[1];
    expect(group(workflow)).toBeTruthy();
    expect(group(workflow)).toBe(group(show));
  });

  it('offers exactly the published steps and gives every one a ramp the sampler covers', () => {
    const input = workflow.match(/\n {6}step:\n([\s\S]*?)\n\npermissions:/)?.[1] ?? '';
    const offered = [...input.matchAll(/- '(\d+)'/g)].map(match => Number(match[1]));
    expect(offered).toEqual([...RUSH_STEPS]);
    for (const step of RUSH_STEPS) {
      expect(workflow).toContain(`${step}) ramp=${RUSH_RAMP_MS[step]} ;;`);
    }
  });

  it('keeps every job alive through the longest barrier, sample window and drain', () => {
    const minutes = (text: string): number =>
      Number(/timeout-minutes: (\d+)/.exec(text)?.[1] ?? Number.NaN);
    const longestRamp = Math.max(...Object.values(RUSH_RAMP_MS)) / 60_000;
    const barrier = 35;
    const sampling = barrier + longestRamp + 10 + PLATFORM_DRAIN_GRACE_MS / 60_000;
    // Stop, final reads and the artifact upload need real room after the window.
    expect(minutes(job('platform'))).toBeGreaterThanOrEqual(sampling + 10);
    const runner = job('shard');
    const step = /Run the entry rush runner[\s\S]*?timeout-minutes: (\d+)/.exec(runner)?.[1];
    // The spec stops itself 30 minutes after the barrier; the step must outlive that.
    expect(Number(step)).toBeGreaterThanOrEqual(barrier + 30 + 5);
    expect(minutes(runner)).toBeGreaterThan(Number(step) + 5);
  });

  it('runs 16 runners at one barrier', () => {
    expect(workflow).toContain('shard: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]');
    expect(workflow).toContain('max-parallel: 16');
    expect(workflow).toContain("RUSH_SHARD_COUNT: '16'");
  });

  it('offers a together arrival only for steps the runners can hold, and refuses before seeding', () => {
    const input = workflow.match(/\n {6}arrival:\n([\s\S]*?)\n\npermissions:/)?.[1] ?? '';
    expect(input).toContain("default: 'ramp'");
    expect([...input.matchAll(/- '(\w+)'/g)].map(match => match[1])).toEqual(['ramp', 'together']);
    const fits = RUSH_STEPS.filter(step => Math.ceil(step / 16) <= RUSH_MAX_CONTEXTS_PER_RUNNER);
    const prepare = job('prepare');
    expect(prepare).toContain(fits.map(step => `"$STEP" != '${step}'`).join(' && '));
    expect(prepare.indexOf('Confirm the arrival pattern')).toBeLessThan(
      prepare.indexOf('Seed the rush fixture')
    );
    expect(prepare).toContain('if [[ "$ARRIVAL" == \'together\' ]]; then ramp=0; fi');
    expect(job('shard')).toContain('RUSH_ARRIVAL: ${{ inputs.arrival }}');
  });

  it('uses a Stripe sandbox key only and refuses anything else before seeding', () => {
    expect(workflow).toContain('sk_test_*');
    expect(workflow).not.toMatch(/sk_live|STRIPE_SECRET_KEY(?!\w)/);
    expect(job('prepare').indexOf('sk_test_*')).toBeLessThan(
      job('prepare').indexOf('Seed the rush fixture')
    );
  });

  it('uses the app sandbox key everywhere and proves the endpoint before it seeds', () => {
    expect(workflow).not.toContain('RUSH_STRIPE');
    expect(workflow.match(/secrets\.STRIPE_TEST_SECRET_KEY/g)?.length).toBeGreaterThanOrEqual(4);
    const prepare = job('prepare');
    expect(prepare.indexOf('entry-rush-endpoint-check.ts')).toBeGreaterThan(-1);
    expect(prepare.indexOf('entry-rush-endpoint-check.ts')).toBeLessThan(
      prepare.indexOf('Seed the rush fixture')
    );
  });

  it('publishes the evidence even when the step fails', () => {
    const judge = job('aggregate').slice(job('aggregate').indexOf('Judge the step'));
    expect(judge.indexOf('set +e')).toBeLessThan(judge.indexOf('entry-rush-aggregate.ts'));
    expect(judge.indexOf('GITHUB_STEP_SUMMARY')).toBeLessThan(judge.indexOf('exit $status'));
  });

  it('starts from an empty fixture and marks the teardown before it seeds', () => {
    const prepare = job('prepare');
    expect(prepare.indexOf('verify-clean')).toBeLessThan(prepare.indexOf('Mark rush teardown'));
    expect(prepare.indexOf('Mark rush teardown')).toBeLessThan(
      prepare.indexOf('Seed the rush fixture')
    );
  });

  it('always tears down after the aggregate and proves the fixture is gone', () => {
    const cleanup = job('cleanup');
    expect(cleanup).toContain('needs: [prepare, shard, platform, aggregate]');
    expect(cleanup).toContain(
      "if: ${{ always() && needs.prepare.outputs.teardown-required == 'true' }}"
    );
    expect(cleanup.indexOf('entry-rush-fixture.ts teardown')).toBeLessThan(
      cleanup.indexOf('entry-rush-fixture.ts verify-clean')
    );
  });

  it('reconciles, then judges, from reports bound to the shards', () => {
    const aggregate = job('aggregate');
    expect(aggregate).toContain('RUSH_RECONCILE_OUT: test-results/load/reconcile.json');
    expect(aggregate.indexOf('entry-rush-fixture.ts reconcile')).toBeLessThan(
      aggregate.indexOf('entry-rush-aggregate.ts')
    );
    expect(aggregate).toContain('"$COMPUTE_TIER"');
  });

  it('uploads JSON only, never traces', () => {
    expect(workflow).not.toMatch(/trace\.zip|\.zip/);
    expect(workflow).toContain('apps/myk9show/test-results/load/entry-rush-*.json');
  });
});
