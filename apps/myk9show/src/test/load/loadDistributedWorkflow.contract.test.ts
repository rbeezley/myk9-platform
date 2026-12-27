import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { G9_NORMAL_SCENARIO, scenarioSessionCount } from './loadScenario';
import { G9_SESSION_SIZES } from './loadSessionSizing';
import { DEFAULT_RETRY_POLICY, worstCaseCleanupMs } from './loadPacketCleanupRetry';
import { DISTRIBUTED_G9_SHARD_COUNT } from './loadShard';
import { DEFAULT_DRAIN_TIMEOUT_MS } from './loadTeardown';

describe('manual distributed load workflow', () => {
  const workflow = readFileSync(
    resolve(process.cwd(), '../../.github/workflows/load-rehearsal.yml'),
    'utf8'
  );

  it('is manual-only and fans the whole workload across every free runner shard', () => {
    expect(workflow).toContain('workflow_dispatch:');
    expect(workflow).not.toMatch(/\b(schedule|push|pull_request):/);
    expect(workflow).toContain('runs-on: ubuntu-latest');

    // Derived from the constant the harness actually validates against, so the
    // topology cannot change in one place and silently disagree with the other.
    const indexes = Array.from({ length: DISTRIBUTED_G9_SHARD_COUNT }, (_, index) => index);
    expect(workflow).toContain(`shard: [${indexes.join(', ')}]`);
    expect(workflow).toMatch(
      new RegExp(`LOAD_TEST_SHARD_COUNT:\\s*['"]?${DISTRIBUTED_G9_SHARD_COUNT}['"]?`)
    );
    // Shards must all be live at the same barrier; throttling below the matrix
    // size would leave some starting after the synchronized start.
    expect(workflow).toContain(`max-parallel: ${DISTRIBUTED_G9_SHARD_COUNT}`);

    // The step name must stay true at every size, so it names no per-shard count.
    expect(workflow).toContain('Run synchronized load shard with generator telemetry');
    expect(workflow).not.toMatch(/\d+\/\d+-session shard/);
  });

  it('offers exactly the published session sizes and threads the choice to shards and aggregate', () => {
    const input = workflow.match(/\n {6}sessions:\n([\s\S]*?)\n\npermissions:/)?.[1] ?? '';
    expect(input).toContain('type: choice');
    expect(input).toContain("default: '358'");
    const options = [...input.matchAll(/^\s+- '(\d+)'$/gm)].map(match => Number(match[1]));
    expect(options).toEqual([...G9_SESSION_SIZES]);
    // Shard step and aggregate step each read the same input; a job that missed
    // it would build a different scenario than its siblings.
    // Shard step, aggregate step, and the series' step-verdict script (MYK9-3026).
    expect(workflow.match(/LOAD_TEST_SESSIONS: \$\{\{ inputs\.sessions \}\}/g)).toHaveLength(3);
    const defaultSessions = scenarioSessionCount(G9_NORMAL_SCENARIO);
    expect(options).toContain(defaultSessions);
  });

  describe('step series (MYK9-3026)', () => {
    const ladder = workflow.slice(workflow.indexOf('\n  ladder:\n'));

    it('takes the remaining sizes and the commit pin, both defaulting to a plain single run', () => {
      expect(workflow).toMatch(/ladder_next:\n[\s\S]*?default: ''\n\s+type: string/);
      expect(workflow).toMatch(/ladder_sha:\n[\s\S]*?default: ''\n\s+type: string/);
    });

    it('has no approval bypass in code', () => {
      expect(workflow).not.toContain('triggering_actor');
      expect(workflow).not.toContain('ladder_chained');
      expect(workflow).not.toContain('ladder_series');
      expect(workflow).not.toMatch(/environment:\s*\$\{\{/);
    });

    it('judges after the restore, with its own criteria, and never trusts the G9 verdict', () => {
      expect(ladder).toContain('needs: [prepare, aggregate, cleanup]');
      expect(ladder).toContain('scripts/load-step-verdict.ts');
      expect(ladder).toContain("needs.cleanup.result == 'success'");
      expect(ladder).toContain("steps.verdict.outputs.passed == 'true'");
    });

    it('starts the next step with the workflow token, chained, never interpolating inputs into the shell', () => {
      expect(ladder).toContain('actions: write');
      expect(ladder).toContain('gh workflow run load-rehearsal.yml');
      expect(ladder).toContain('-f ladder_sha="$SERIES_SHA"');
      expect(ladder).toContain('-f ladder_next="$rest"');
      const scripts = [...ladder.matchAll(/run: \|\n([\s\S]*?)(?=\n\s{6}- |\n\s{4}\S|$)/g)].map(
        match => match[1]
      );
      expect(scripts).toHaveLength(2);
      for (const script of scripts) expect(script).not.toContain('${{');
    });

    it('pins every later step to the commit the series started on, before anything touches the database', () => {
      const pin = workflow.indexOf('Pin a series step to the commit it started on');
      expect(pin).toBeGreaterThan(-1);
      expect(pin).toBeLessThan(workflow.indexOf('- name: Confirm the approved target'));
      const block = workflow.slice(pin, workflow.indexOf('- name: Confirm the approved target'));
      expect(block).toContain("if: ${{ inputs.ladder_sha != '' }}");
      expect(block).toContain('"$SERIES_SHA" != "$THIS_SHA"');
      expect(block).toContain('exit 1');
    });

    it("passes the first step's commit on, and only to a known step size", () => {
      expect(ladder).toContain('SERIES_SHA: ${{ inputs.ladder_sha || github.sha }}');
      expect(ladder).toContain('^(100|150|200|250|300)$');
    });

    it('never dispatches from a re-run attempt', () => {
      expect(ladder).toContain('github.run_attempt == 1');
    });

    it('keeps the ladder the only job that can write actions', () => {
      const before = workflow.slice(0, workflow.indexOf('\n  ladder:\n'));
      expect(before).not.toContain('actions: write');
    });
  });

  it('records the Postgres start time before load and checks it before evidence is written', () => {
    expect(workflow).toContain(
      'postmaster-start: ${{ steps.postmaster.outputs.postmaster-start }}'
    );
    expect(workflow).toContain('run: pnpm exec tsx scripts/load-postmaster-check.ts');
    expect(workflow.indexOf('id: postmaster')).toBeLessThan(workflow.indexOf('id: window'));
    // The AFTER read lives in the platform job (end of sampling), and the
    // comparison in aggregation; no cleanup-job compare can publish PASS first.
    const platformStart = workflow.indexOf('\n  platform:\n');
    const platformJob = workflow.slice(platformStart, workflow.indexOf('\n  shard:\n'));
    expect(platformJob).toContain(
      'LOAD_TEST_POSTMASTER_BEFORE: ${{ needs.prepare.outputs.postmaster-start }}'
    );
    expect(workflow).not.toContain('load-postmaster-check.ts compare');
    expect(workflow).not.toContain('Fail the run if Postgres restarted');
  });

  it('samples the platform from a browser-free job whose artifact name pairs', () => {
    // Name-pairing only: the load-bearing guard is the behavioral throw in
    // loadShardAggregation when a shard carries telemetry. A typo in either
    // half of this artifact name would otherwise surface only during a live
    // rehearsal against shared staging.
    const uploads = workflow.match(/name: load-platform/g) ?? [];
    expect(uploads).toHaveLength(2);
    expect(workflow).toContain('run: pnpm exec tsx scripts/run-load-platform.ts');
    expect(workflow).toContain('needs: [prepare, shard, platform]');
    expect(workflow).toContain('needs: [prepare, shard, platform, aggregate]');
    // The sampler must not build or drive a browser; that co-location is the
    // defect this job exists to remove.
    // Slice to the NEXT top-level job, not to a named one: keying off '  shard:'
    // returns '' if the jobs are ever reordered, and both assertions below would
    // then pass vacuously.
    const platformStart = workflow.indexOf('\n  platform:\n');
    expect(platformStart).toBeGreaterThan(-1);
    const nextJob = workflow.slice(platformStart + 1).search(/\n {2}[\w-]+:\n/);
    expect(nextJob).toBeGreaterThan(0);
    const platformJob = workflow.slice(platformStart, platformStart + 1 + nextJob);
    expect(platformJob).toContain('run-load-platform.ts');
    expect(platformJob).not.toContain('playwright');
    expect(platformJob).not.toContain('LOAD_TEST_START_APP');
    expect(platformJob).toContain('LOAD_TEST_ADMIN_DB_PORT');
    expect(platformJob).toContain(':${{ env.LOAD_TEST_ADMIN_DB_PORT }}/postgres');
  });

  it('fails closed on target confirmation and always restores the canonical seed', () => {
    expect(workflow).toContain('SUPABASE_SERVICE_ROLE_KEY');
    expect(workflow).toContain('SUPABASE_DB_PASSWORD');
    expect(workflow).toContain('restore-required: ${{ steps.restore.outputs.required }}');
    expect(workflow).toContain('id: restore');
    expect(workflow).toContain(
      "if: ${{ always() && needs.prepare.outputs.restore-required == 'true' }}"
    );
    expect(workflow).not.toContain(
      "if: ${{ always() && needs.prepare.result == 'success' }}\n    runs-on: ubuntu-latest\n    timeout-minutes: 12"
    );
    expect(workflow).toContain('supabase/seed-demo.sql');
    expect(workflow).toContain('517|504|0');
    // MYK9-558: the load fixture is opt-in. Prepare applies it after the lean
    // reseed; the restore is the lean reseed alone, which removes it.
    expect(workflow.match(/-f supabase\/seed-demo\.sql/g)).toHaveLength(2);
    expect(workflow.match(/-f supabase\/seed-load-fixture\.sql/g)).toHaveLength(1);
    const lean = workflow.indexOf('-f supabase/seed-demo.sql');
    const applied = workflow.indexOf('-f supabase/seed-load-fixture.sql');
    const prepareCheck = workflow.indexOf('517|504|0');
    expect(applied).toBeGreaterThan(lean);
    expect(prepareCheck).toBeGreaterThan(applied);
    // MYK9-3026: the demo show is re-dated by its own file, once, after the fixture and before the
    // postcondition; the restore (lean reseed) puts the canonical dates back.
    expect(workflow.match(/-f supabase\/seed-load-demo-show-day\.sql/g)).toHaveLength(1);
    const dated = workflow.indexOf('-f supabase/seed-load-demo-show-day.sql');
    expect(dated).toBeGreaterThan(applied);
    expect(prepareCheck).toBeGreaterThan(dated);
    // MYK9-3608: rows are aged once, after the last file that writes them; the restore is not aged.
    expect(workflow.match(/-f supabase\/seed-load-age-rows\.sql/g)).toHaveLength(1);
    const aged = workflow.indexOf('-f supabase/seed-load-age-rows.sql');
    expect(aged).toBeGreaterThan(dated);
    expect(prepareCheck).toBeGreaterThan(aged);
    const restore = workflow.slice(workflow.indexOf('Restore canonical seed'));
    expect(restore).not.toContain('seed-load-fixture.sql');
    expect(restore).not.toContain('seed-load-age-rows.sql');
    expect(restore).toContain('"13|0|0"');
    // The restore removes the fixture on every show, so the multi-show check
    // must expect nothing left; the prepare value 1260|0|3 here failed every
    // correct restore (MYK9-1271).
    expect(restore).toContain('[[ "$multi" == "0|0|0" ]]');
    expect(restore).not.toContain('1260|0|3');
    expect(workflow).toContain(
      "has_function_privilege('authenticated', 'public.ringside_update_entry(uuid,jsonb,integer,timestamptz)', 'EXECUTE')"
    );
    expect(workflow).toContain('Abort and drain in-flight scoring work');
    expect(workflow).toContain('scripts/load-cleanup.ts');
    expect(workflow).toContain("LOAD_TEST_ADMIN_DB_PORT: '6543'");
    const cleanup = workflow.slice(workflow.indexOf('Abort and drain in-flight scoring work'));
    expect(cleanup).toContain(':${{ env.LOAD_TEST_ADMIN_DB_PORT }}/postgres');
    expect(workflow.match(/scripts\/load-packet-cleanup\.ts/g)).toHaveLength(2);
    expect(workflow.match(/Clear canonical trial packet snapshots/g)).toHaveLength(2);
    expect(workflow).toContain('Verify Supabase CPU/IO telemetry source');
    expect(workflow).toContain('Mark rehearsal ownership window');
    expect(workflow).toContain('clock_timestamp()');
    expect(workflow).toContain('LOAD_TEST_OWNED_SINCE_US');
    expect(workflow).toContain('${{ env.LOAD_TEST_PROJECT_REF }}');
    expect(workflow).toContain('${{ env.LOAD_TEST_DB_HOST }}');
    expect(workflow).toContain('${LOAD_TEST_ADMIN_DB_PORT}');
    expect(workflow).not.toMatch(
      /postgresql:\/\/postgres\.\$\{LOAD_TEST_PROJECT_REF\}@\$\{LOAD_TEST_DB_HOST\}:5432\/postgres/
    );
    expect(workflow.indexOf('Abort and drain in-flight scoring work')).toBeLessThan(
      workflow.indexOf('Restore canonical seed')
    );
    expect(workflow.indexOf('Mark rehearsal ownership window')).toBeLessThan(
      workflow.indexOf('Mark canonical restoration required')
    );
    expect(workflow.indexOf('Verify Supabase CPU/IO telemetry source')).toBeLessThan(
      workflow.indexOf('Canonical reseed')
    );
    const firstPacketCleanup = workflow.indexOf('Clear canonical trial packet snapshots');
    const firstSeed = workflow.indexOf('Canonical reseed');
    const secondPacketCleanup = workflow.lastIndexOf('Clear canonical trial packet snapshots');
    const secondSeed = workflow.lastIndexOf('Restore canonical seed');
    expect(firstPacketCleanup).toBeLessThan(firstSeed);
    expect(secondPacketCleanup).toBeLessThan(secondSeed);
  });

  it('still restores after a failed packet clear, relying on the seed to refuse atomically (MYK9-126)', () => {
    const cleanupJob = workflow.slice(workflow.indexOf('\n  cleanup:'));
    const step = (name: string) => {
      const start = cleanupJob.indexOf(`- name: ${name}`);
      const next = cleanupJob.indexOf('- name:', start + 1);
      return cleanupJob.slice(start, next === -1 ? undefined : next);
    };
    expect(step('Abort and drain in-flight scoring work')).toContain('id: drain');
    // The step must outlive the script's own retries, with a minute for install
    // and startup, and the job must still have room for the drain and restore.
    const stepMinutes = Number(
      /timeout-minutes: (\d+)/.exec(step('Clear canonical trial packet snapshots'))?.[1]
    );
    expect(stepMinutes * 60_000).toBeGreaterThanOrEqual(
      worstCaseCleanupMs(DEFAULT_RETRY_POLICY) + 60_000
    );
    const drainMinutes = Number(
      /timeout-minutes: (\d+)/.exec(step('Abort and drain in-flight scoring work'))?.[1]
    );
    const redrain = step('Confirm scoring is still drained before reseed');
    const redrainMinutes = Number(/timeout-minutes: (\d+)/.exec(redrain)?.[1]);
    // Each drain step outlives the script's own deadline (DEFAULT_DRAIN_TIMEOUT_MS).
    expect(drainMinutes * 60_000).toBeGreaterThan(DEFAULT_DRAIN_TIMEOUT_MS + 60_000);
    expect(redrainMinutes * 60_000).toBeGreaterThan(DEFAULT_DRAIN_TIMEOUT_MS + 60_000);
    const jobMinutes = Number(/timeout-minutes: (\d+)/.exec(cleanupJob)?.[1]);
    expect(jobMinutes).toBeGreaterThanOrEqual(stepMinutes + drainMinutes + redrainMinutes + 3);
    // MYK9-126: the reseed is gated on a SECOND drain taken after the packet
    // clear, so a quiet window observed ten minutes earlier cannot authorize it.
    expect(redrain).toContain('id: redrain');
    expect(redrain).toContain('scripts/load-cleanup.ts');
    expect(redrain).toContain('LOAD_TEST_OWNED_SINCE_US');
    // A timed-out first drain must not skip the restore: the packet clear and
    // the redrain still run, and only the redrain authorizes the reseed.
    expect(redrain).toContain('if: ${{ !cancelled() }}');
    expect(step('Clear canonical trial packet snapshots')).toContain('if: ${{ !cancelled() }}');
    expect(cleanupJob.indexOf('Clear canonical trial packet snapshots')).toBeLessThan(
      cleanupJob.indexOf('Confirm scoring is still drained before reseed')
    );
    expect(cleanupJob.indexOf('Confirm scoring is still drained before reseed')).toBeLessThan(
      cleanupJob.indexOf('- name: Restore canonical seed')
    );
    expect(step('Restore canonical seed')).toContain(
      "if: ${{ !cancelled() && steps.redrain.outcome == 'success' }}"
    );
    expect(step('Verify restored postcondition')).toContain(
      "if: ${{ !cancelled() && steps.reseed.outcome == 'success' }}"
    );

    // The premise: every packet preflight RAISEs inside the seed's one transaction,
    // so leftover snapshots abort the reseed before it changes anything.
    const seed = readFileSync(resolve(process.cwd(), '../../supabase/seed-demo.sql'), 'utf8');
    const begin = seed.indexOf('\nBEGIN;');
    const commit = seed.lastIndexOf('\nCOMMIT;');
    const preflights = [
      ...seed.matchAll(/RAISE EXCEPTION 'seed-demo preflight: remove [^']*trial packet/g),
    ];
    expect(preflights.length).toBeGreaterThanOrEqual(3);
    expect(seed.slice(0, begin)).not.toMatch(/^\s*(DELETE|UPDATE|INSERT)\b/m);
    for (const preflight of preflights) {
      expect(preflight.index).toBeGreaterThan(begin);
      expect(preflight.index).toBeLessThan(commit);
    }
    expect(seed.indexOf('\nCOMMIT;')).toBe(commit);
  });

  it('approval-gates the preparation job once and offers a realistic preparation window', () => {
    // One reviewed environment in the whole workflow, on the preparation job. A step series
    // (MYK9-3026) never bypasses it in code; the owner switches the reviewer rule off by hand.
    // The later jobs name the unreviewed password environment (MYK9-3504).
    expect(workflow.match(/^ +environment: load-rehearsal$/gm)).toHaveLength(1);
    expect(workflow).toContain("default: '25'");
    expect(workflow).toContain("- '25'");
    expect(workflow).toContain("- '35'");
    // '15' was withdrawn with the 16-shard topology: per-shard setup is a full
    // production build plus Playwright, and 16 simultaneous runner allocations
    // add latency on top. A shard that misses the barrier fails the whole run.
    expect(workflow).not.toContain("- '15'");
    // The reseed is irreversible, so headroom must be checked before it.
    const preflight = workflow.indexOf('Verify enough concurrent-runner headroom');
    expect(preflight).toBeGreaterThan(-1);
    expect(preflight).toBeLessThan(workflow.indexOf('Canonical reseed'));
    // NCR-2026-08-27-01: the ceiling is account-wide, so the gate must not be
    // counting through the repo-scoped GITHUB_TOKEN. These pin the wiring only;
    // the counting and refusal behaviour is covered by
    // loadRunnerHeadroom.test.ts, which exercises the logic rather than the text.
    expect(workflow).toContain('scripts/load-runner-headroom.ts');
    expect(workflow).toContain('HEADROOM_GITHUB_TOKEN: ${{ secrets.HEADROOM_GITHUB_TOKEN }}');
    expect(workflow).not.toMatch(/repos\/\$\{GITHUB_REPOSITORY\}\/actions\/runs/);
    expect(workflow).toMatch(
      /name: Load shard \$\{\{ matrix\.shard \}\}[\s\S]*?timeout-minutes: 90/
    );
    expect(workflow).toMatch(
      /name: Run synchronized [\s\S]*?\n {8}timeout-minutes: 58\n {8}run: pnpm test:load:playwright/
    );
  });

  it('passes every per-show staff credential to the shards and checks them pre-reseed', () => {
    // The runner authenticates one staff credential PER SHOW. Unwired, all three
    // resolve to undefined, assertStaffCredentialsComplete throws inside the
    // shard job, and because that is after the reseed it burns the approved
    // window rather than refusing the dispatch.
    // Each name must appear in the shard, presence check, and scope check. A bare toContain here is
    // vacuous: drop the shard's line and the preflight's copy still satisfies it,
    // which is exactly how the original wiring gap would have slipped back in.
    for (const index of [1, 2, 3]) {
      const name = `E2E_LOAD_SECRETARY_${index}_PASSWORD`;
      expect(workflow).toContain(`${name}: \${{ secrets.${name} }}`);
      expect(workflow.match(new RegExp(`${name}: `, 'g'))).toHaveLength(3);
    }

    const preflight = workflow.indexOf('Verify per-show staff credentials are provisioned');
    expect(preflight).toBeGreaterThan(-1);
    expect(preflight).toBeLessThan(workflow.indexOf('Canonical reseed'));
    expect(workflow).toContain('scripts/load-staff-preflight.ts');
  });

  it('checks authenticated scope after reseed and before the synchronized window', () => {
    const check = workflow.indexOf('- name: Verify staff scope after reseed');
    expect(check).toBeGreaterThan(workflow.indexOf('- name: Canonical reseed'));
    expect(check).toBeGreaterThan(workflow.indexOf('- name: Mark canonical restoration required'));
    expect(check).toBeLessThan(workflow.indexOf('- name: Set synchronized load window'));
    const step = workflow.slice(check, workflow.indexOf('- name: Set synchronized load window'));
    expect(step).toContain('scripts/load-staff-preflight.ts --verify-scope');
    for (const name of ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY', 'E2E_SECRETARY_PASSWORD']) {
      expect(step).toContain(`${name}: \${{ secrets.${name} }}`);
    }
  });

  it('runs the load anti-rot check by directory, not by an enumerated file list', () => {
    // The list this replaced had drifted seven files behind the directory —
    // every test file from the multi-show reshape plus the headroom gate. A
    // hand-maintained allowlist fails silently: the new test passes locally
    // (you named it) and simply never runs in the fast CI check. Selecting the
    // directory is what makes that structurally impossible, so it is pinned.
    const pkg = JSON.parse(readFileSync(resolve(__dirname, '../../../package.json'), 'utf8')) as {
      scripts: Record<string, string>;
    };
    expect(pkg.scripts['test:load:unit']).toBe('vitest run src/test/load');
  });

  it('offers the simultaneous start as an opt-in that defaults to the ramped comparison workload and survives the step series (MYK9-3229)', () => {
    expect(workflow).toMatch(
      /start_mode:[\s\S]*?default: 'ramped'\n\s+type: choice\n\s+options:\n\s+- 'ramped'\n\s+- 'simultaneous'/
    );
    const shardJob = workflow.split('\n  shard:\n')[1].split('\n  aggregate:\n')[0];
    expect(shardJob).toContain('LOAD_TEST_START_MODE: ${{ inputs.start_mode }}');
    expect(workflow.split('LOAD_TEST_START_MODE: ${{ inputs.start_mode }}')).toHaveLength(2);
    expect(workflow).toContain('START_MODE: ${{ inputs.start_mode }}');
    expect(workflow).toContain('-f start_mode="$START_MODE"');
  });

  it('labels the evidence with the compute size chosen at dispatch, not a hardcoded tier', () => {
    expect(workflow).toContain('LOAD_TEST_COMPUTE_TIER: ${{ inputs.compute_tier }}');
    expect(workflow).not.toContain('LOAD_TEST_COMPUTE_TIER: Micro');
    expect(workflow).toMatch(/compute_tier:[\s\S]*?type: choice[\s\S]*?- 'Medium'/);
  });

  it('uploads JSON shard diagnostics and excludes trace archives for security', () => {
    const uploadStart = workflow.indexOf('      - name: Upload shard observation');
    const uploadEnd = workflow.indexOf('\n  aggregate:', uploadStart);
    expect(uploadStart).not.toBe(-1);
    expect(uploadEnd).not.toBe(-1);
    expect(uploadEnd).toBeGreaterThan(uploadStart);
    const upload = workflow.slice(uploadStart, uploadEnd);
    expect(upload).toMatch(
      /path: \|\s+apps\/myk9show\/test-results\/load-shards\/shard-\$\{\{ matrix\.shard \}\}\.json\s+apps\/myk9show\/test-results\/load-shards\/shard-\*-failure\.json\s+apps\/myk9show\/test-results\/load-shards\/shard-\*-page-states\.json\s+if-no-files-found: warn/
    );
    expect(upload).toContain('JSON-only by design');
    expect(upload).not.toContain('.zip');
    expect(upload).not.toContain('test-results/load/');
    expect(workflow).toContain(
      'LOAD_TEST_SHARD_FAILURE_FILE: shard-${{ matrix.shard }}-failure.json'
    );
  });

  it('does not depend on Vercel or paid runner labels', () => {
    expect(workflow).not.toMatch(/VERCEL|larger-runner|self-hosted/i);
  });
});

describe('routine load harness validation', () => {
  const workflow = readFileSync(resolve(process.cwd(), '../../.github/workflows/ci.yml'), 'utf8');

  it('runs unit contracts and Playwright discovery without load credentials', () => {
    expect(workflow).toContain('pnpm --filter @myk9/show test:load:unit');
    expect(workflow).toContain('pnpm --filter @myk9/show test:load:list');
    expect(workflow).toContain('LOAD_TEST_MODE: discovery');
  });

  it('validates the whole step list as strictly ascending before the database is touched', () => {
    const workflow = readFileSync(
      resolve(process.cwd(), '../../.github/workflows/load-rehearsal.yml'),
      'utf8'
    );
    const check = workflow.indexOf('name: Check the step list is ascending');
    expect(check).toBeGreaterThan(-1);
    expect(check).toBeLessThan(workflow.indexOf('name: Confirm the approved target'));
    expect(workflow).toContain('Steps must rise');
  });
});
