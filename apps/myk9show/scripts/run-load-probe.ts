import { loadWorkloadVersion } from '../src/test/load/loadWorkloadVersion';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { assertFixtureSignInAllowed } from '../src/test/productionFixtureGuard';
import { LOAD_CLASS_AUTHENTICATED_COLUMN_SELECT } from '../src/test/load/loadClassColumns';
import {
  probeTarget,
  parseProbeConfig,
  probeInvalidReasons,
  probeRoles,
  renderProbeEvidence,
  type ProbePhaseResult,
} from '../src/test/load/loadProbe';
import { startLoadPlatformSampler } from '../src/test/load/loadPlatformSampler';
import { LoadVirtualUser, type VirtualUserRole } from '../src/test/load/loadVirtualUser';
import { G9_NORMAL_SCENARIO } from '../src/test/load/loadScenario';

/**
 * Idle probe (MYK9-3200): a few API readers, a database-cost report. Reads only; nothing is
 * seeded or restored. Sign-in uses the demo exhibitor and secretary accounts.
 */

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing ${name}.`);
  return value;
}

function delay(milliseconds: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, milliseconds));
}

async function accessToken(url: string, anonKey: string, role: VirtualUserRole): Promise<string> {
  const [emailName, passwordName] =
    role === 'exhibitor'
      ? ['E2E_DEMO_EXHIBITOR_EMAIL', 'E2E_DEMO_EXHIBITOR_PASSWORD']
      : ['E2E_SECRETARY_EMAIL', 'E2E_SECRETARY_PASSWORD'];
  const client = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await client.auth.signInWithPassword({
    email: required(emailName),
    password: required(passwordName),
  });
  if (error || !data.session) {
    throw new Error(
      `Could not sign in the ${role} probe account: ${error?.message ?? 'no session'}`
    );
  }
  return data.session.access_token;
}

/** Every non-2xx response any reader saw, retried or not (a recovered one still marks a degraded run). */
let apiErrorResponses = 0;

async function measuredPhase(
  label: string,
  sessions: number,
  run: (
    record: (result: { requests: number; failed: number; rows: number }) => void
  ) => Promise<number>
): Promise<ProbePhaseResult> {
  const sampler = await startLoadPlatformSampler(
    probeEnv,
    G9_NORMAL_SCENARIO.targets.databaseConnectionCap
  );
  const startedAt = Date.now();
  const errorsBefore = apiErrorResponses;
  let requests = 0;
  let failedRequests = 0;
  let rows = 0;
  let passes: number;
  let windowMs: number;
  try {
    passes = await run(result => {
      requests += result.requests;
      failedRequests += result.failed;
      rows += result.rows;
    });
    windowMs = Date.now() - startedAt;
  } catch (error) {
    // The sampler's timers would otherwise hold the process open until the job times out.
    await sampler.stop().catch(() => undefined);
    throw error;
  }
  const platform = await sampler.stop();
  return {
    label,
    sessions,
    passes,
    requests,
    failedRequests,
    apiErrorResponses: apiErrorResponses - errorsBefore,
    rows,
    windowMs,
    platform,
  };
}

const config = parseProbeConfig(process.env);
const target = probeTarget(process.env.LOAD_TEST_SUPABASE_PROJECT_REF);
const url = target.supabaseUrl;
const anonKey = required('VITE_SUPABASE_ANON_KEY');
// The sampler reads the database named by the approved ref, not by a URL secret.
const probeEnv: NodeJS.ProcessEnv = { ...process.env, SUPABASE_DB_URL: target.dbUrl };
assertFixtureSignInAllowed(url, 'load probe sign-in');

const tokens = new Map<VirtualUserRole, string>();
for (const role of new Set(
  probeRoles({ sessions: Math.max(...config.sizes), role: config.role })
)) {
  tokens.set(role, await accessToken(url, anonKey, role));
}

function createUsers(sessions: number): LoadVirtualUser[] {
  return probeRoles({ sessions, role: config.role }).map(
    role =>
      new LoadVirtualUser(
        {
          supabaseUrl: url,
          anonKey,
          accessToken: tokens.get(role) ?? '',
          role,
          onApiError: () => {
            apiErrorResponses += 1;
          },
        },
        LOAD_CLASS_AUTHENTICATED_COLUMN_SELECT
      )
  );
}

async function passAll(
  users: readonly LoadVirtualUser[],
  record: (result: { requests: number; failed: number; rows: number }) => void
): Promise<number> {
  const results = await Promise.all(users.map(user => user.syncOnce()));
  for (const result of results) {
    record({
      requests: result.samples.length,
      failed: result.samples.filter(sample => !sample.ok).length,
      rows: result.rows,
    });
  }
  return results.length;
}

const phases: ProbePhaseResult[] = [];
// Same sampler, no readers: what the project does by itself over a comparable window.
if (config.idleControlMs > 0) {
  phases.push(
    await measuredPhase('Idle control', 0, async () => {
      await delay(config.idleControlMs);
      return 0;
    })
  );
}
for (const size of config.sizes) {
  const users = createUsers(size);
  try {
    // The first pass is a cold device's full hydration; the rest are what a connected device repeats.
    phases.push(
      await measuredPhase('First pass (cold hydration)', size, record => passAll(users, record))
    );
    phases.push(
      await measuredPhase('Steady passes (delta polling)', size, async record => {
        let passes = 0;
        for (let index = 0; index < config.steadyPasses; index += 1) {
          if (index > 0) await delay(config.passGapMs);
          passes += await passAll(users, record);
        }
        return passes;
      })
    );
  } finally {
    for (const user of users) user.stop();
    await Promise.all(users.map(user => user.drain()));
  }
}

const generatedAt = new Date().toISOString();
// MYK9-3244: a probe with the class bundle on is a different reader workload.
const workloadVersion = loadWorkloadVersion();
const markdown = renderProbeEvidence({
  generatedAt,
  workloadVersion,
  computeTier: process.env.LOAD_PROBE_COMPUTE_TIER ?? 'unlabelled',
  config,
  phases,
});
const directory = resolve(process.env.LOAD_PROBE_OUTPUT_DIR ?? 'test-results/load-probe');
mkdirSync(directory, { recursive: true });
writeFileSync(resolve(directory, 'probe.md'), markdown, 'utf8');
writeFileSync(
  resolve(directory, 'probe.json'),
  `${JSON.stringify({ generatedAt, workloadVersion, config, phases }, null, 2)}\n`,
  'utf8'
);
process.stdout.write(`${markdown}\n`);
if (process.env.GITHUB_STEP_SUMMARY) {
  writeFileSync(process.env.GITHUB_STEP_SUMMARY, markdown, { flag: 'a' });
}
if (probeInvalidReasons(phases).length > 0) process.exitCode = 1;
