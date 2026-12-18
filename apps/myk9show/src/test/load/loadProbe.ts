import type { PlatformObservation } from './loadEvaluation';
import { renderDatabaseCost } from './loadStatementCost';
import type { VirtualUserRole } from './loadVirtualUser';

/**
 * Idle probe (MYK9-3200): an unsaturated ladder of API readers (1, 10, 25, 50, 100) against
 * the project while nothing else runs, so an efficiency fix can be measured in minutes
 * instead of by a saturating rehearsal. API readers only: they are not browsers, so this
 * measures table-sync cost per reader, not page work. Pure helpers only;
 * `scripts/run-load-probe.ts` does the network work.
 */

export const PROBE_MIN_SESSIONS = 1;
export const PROBE_MAX_SESSIONS = 100;
export const PROBE_MIN_IDLE_CONTROL_MS = 10_000;
export const PROBE_MAX_IDLE_CONTROL_MS = 120_000;
export const PROBE_MAX_STEADY_PASSES = 10;
export const PROBE_MIN_PASS_GAP_MS = 5_000;
export const PROBE_MAX_PASS_GAP_MS = 60_000;

export type ProbeRole = VirtualUserRole | 'mixed';

export interface ProbeConfig {
  /** Ladder of reader counts, ascending, run one after another. */
  sizes: number[];
  /** Quiet window with no readers, sampled the same way: the project's own background cost. 0 skips it. */
  idleControlMs: number;
  /** Passes after the first (hydration) pass, each separated by `passGapMs`. */
  steadyPasses: number;
  passGapMs: number;
  role: ProbeRole;
}

function integerInRange(
  env: NodeJS.ProcessEnv,
  name: string,
  fallback: number,
  min: number,
  max: number
): number {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be an integer from ${min} to ${max}.`);
  }
  return value;
}

function parseSizes(raw: string | undefined): number[] {
  const sizes = (raw === undefined || raw === '' ? '1' : raw).split(',').map(Number);
  const ascending = sizes.every((size, index) => index === 0 || size > sizes[index - 1]);
  if (
    sizes.length > 6 ||
    !ascending ||
    !sizes.every(
      size => Number.isInteger(size) && size >= PROBE_MIN_SESSIONS && size <= PROBE_MAX_SESSIONS
    )
  ) {
    throw new Error(
      `LOAD_PROBE_SIZES must be ascending integers from ${PROBE_MIN_SESSIONS} to ${PROBE_MAX_SESSIONS}, e.g. 1,10,25,50,100.`
    );
  }
  return sizes;
}

export function parseProbeConfig(env: NodeJS.ProcessEnv): ProbeConfig {
  const role = env.LOAD_PROBE_ROLE ?? 'mixed';
  if (role !== 'exhibitor' && role !== 'secretary' && role !== 'mixed') {
    throw new Error('LOAD_PROBE_ROLE must be exhibitor, secretary or mixed.');
  }
  return {
    sizes: parseSizes(env.LOAD_PROBE_SIZES),
    idleControlMs: idleControl(env),
    steadyPasses: integerInRange(env, 'LOAD_PROBE_STEADY_PASSES', 3, 1, PROBE_MAX_STEADY_PASSES),
    passGapMs: integerInRange(
      env,
      'LOAD_PROBE_PASS_GAP_MS',
      20_000,
      PROBE_MIN_PASS_GAP_MS,
      PROBE_MAX_PASS_GAP_MS
    ),
    role: role as ProbeRole,
  };
}

function idleControl(env: NodeJS.ProcessEnv): number {
  const raw = env.LOAD_PROBE_IDLE_CONTROL_MS;
  if (raw === undefined || raw === '') return 30_000;
  const value = Number(raw);
  if (
    value !== 0 &&
    !(
      Number.isInteger(value) &&
      value >= PROBE_MIN_IDLE_CONTROL_MS &&
      value <= PROBE_MAX_IDLE_CONTROL_MS
    )
  ) {
    throw new Error(
      `LOAD_PROBE_IDLE_CONTROL_MS must be 0 or ${PROBE_MIN_IDLE_CONTROL_MS} to ${PROBE_MAX_IDLE_CONTROL_MS}.`
    );
  }
  return value;
}

/** Where the probe reads and signs in. The production pooler host is the workflow's own constant. */
export const PROBE_DB_HOST = 'aws-1-us-east-2.pooler.supabase.com';
export const PROBE_DB_PORT = 6543;

/**
 * Both URLs are BUILT from the approved project ref, never taken from operator-supplied
 * secrets, so there is nothing to validate: fixture credentials go to https://<ref>.supabase.co
 * and the sampler reads the pooler user postgres.<ref> on the fixed host. A stale or malformed
 * URL secret cannot redirect either, and no operator URL is ever parsed or echoed. The
 * database password still comes from the environment, as the workflow passes it.
 */
export function probeTarget(approvedRef: string | undefined): {
  supabaseUrl: string;
  dbUrl: string;
} {
  if (!approvedRef || !/^[a-z0-9]{20}$/.test(approvedRef)) {
    throw new Error('LOAD_TEST_SUPABASE_PROJECT_REF must be a 20-character project ref.');
  }
  return {
    supabaseUrl: `https://${approvedRef}.supabase.co`,
    dbUrl: `postgresql://postgres.${approvedRef}@${PROBE_DB_HOST}:${PROBE_DB_PORT}/postgres`,
  };
}

/** Mixed alternates, exhibitor first, so one session is an exhibitor (the common reader). */
export function probeRoles(config: { sessions: number; role: ProbeRole }): VirtualUserRole[] {
  return Array.from({ length: config.sessions }, (_, index) =>
    config.role === 'mixed' ? (index % 2 === 0 ? 'exhibitor' : 'secretary') : config.role
  );
}

export interface ProbePhaseResult {
  label: string;
  /** Readers in this phase; 0 for the idle control. */
  sessions: number;
  /** Reader passes run in this phase, across all sessions. */
  passes: number;
  requests: number;
  failedRequests: number;
  /** Every non-2xx response the readers saw, including ones a retry recovered. */
  apiErrorResponses: number;
  rows: number;
  windowMs: number;
  platform: PlatformObservation;
}

/** Why the probe's numbers cannot be trusted; empty when they can. */
export function probeInvalidReasons(phases: readonly ProbePhaseResult[]): string[] {
  const reasons: string[] = [];
  const failed = probeFailedRequests(phases);
  if (failed > 0) reasons.push(`${failed} failed request(s)`);
  const errorResponses = phases.reduce((sum, phase) => sum + phase.apiErrorResponses, 0);
  if (errorResponses > 0) {
    reasons.push(`${errorResponses} non-2xx response(s), including ones a retry recovered`);
  }
  for (const phase of phases) {
    const incomparable = phase.platform.statementTotals?.incomparableStatements ?? 0;
    if (incomparable > 0) {
      reasons.push(
        `pg_stat_statements was reset or evicted ${incomparable} statement(s) during "${phase.label}"`
      );
    }
    if (!phase.platform.statementTotals) {
      reasons.push(`no statement totals for "${phase.label}" (the pg_stat_statements read failed)`);
    }
  }
  return reasons;
}

export function probeFailedRequests(phases: readonly ProbePhaseResult[]): number {
  return phases.reduce((sum, phase) => sum + phase.failedRequests, 0);
}

function perSessionMs(phase: ProbePhaseResult): number {
  const total = phase.platform.statementTotals?.totalExecTimeMs;
  return total !== undefined && phase.sessions > 0 ? total / phase.sessions : Number.NaN;
}

function ms(value: number): string {
  return Number.isFinite(value) ? String(Math.round(value * 10) / 10) : 'n/a';
}

/** One row per phase: how DB time per reader moves as the ladder climbs. */
function summaryTable(phases: readonly ProbePhaseResult[]): string {
  const rows = phases.map(phase => {
    const total = phase.platform.statementTotals?.totalExecTimeMs;
    const perPass =
      phase.passes > 0 && Number.isFinite(perSessionMs(phase))
        ? perSessionMs(phase) / (phase.passes / phase.sessions)
        : Number.NaN;
    return `| ${phase.sessions} | ${phase.label} | ${total === undefined ? 'n/a' : ms(total)} | ${ms(perSessionMs(phase))} | ${ms(perPass)} | ${phase.requests} | ${Math.round((phase.platform.statementWindowMs ?? Number.NaN) / 100) / 10} |`;
  });
  return `| Readers | Phase | DB time ms | DB ms per reader | DB ms per reader per pass | Requests | Snapshot window s |\n|---|---|---|---|---|---|---|\n${rows.join('\n')}`;
}

export function renderProbeEvidence(input: {
  generatedAt: string;
  /** The reader workload version the run recorded (`LOAD_WORKLOAD_VERSION` when it ran). */
  workloadVersion: string;
  computeTier: string;
  config: ProbeConfig;
  phases: readonly ProbePhaseResult[];
}): string {
  const reasons = probeInvalidReasons(input.phases);
  const result =
    reasons.length === 0
      ? 'valid'
      : `INVALID: ${reasons.join('; ')}; the costs below are not comparable`;
  const sections = input.phases.map(phase => {
    const perPass = phase.passes > 0 ? phase.requests / phase.passes : Number.NaN;
    return `## ${phase.sessions} readers: ${phase.label}

- Reader passes / requests / failed / rows: ${phase.passes} / ${phase.requests} / ${phase.failedRequests} / ${phase.rows}
- Requests per pass: ${Number.isFinite(perPass) ? Math.round(perPass * 10) / 10 : 'n/a'}
- Window: ${Math.round(phase.windowMs / 100) / 10} s
- Peak connections (lower bound): ${phase.platform.observedPeakConnections ?? 'missing'}

${renderDatabaseCost({
  platform: phase.platform,
  sessions: phase.sessions,
  windowMs: phase.platform.statementWindowMs,
  heading: '### Database cost',
})}`;
  });
  return `# MYK9-3200 idle probe evidence

- Result: ${result}
- Generated: ${input.generatedAt}
- Workload version: ${input.workloadVersion} (four table downloads at a time). Armband reads here are NOT limited to an attended show: probe readers hold no attended-show list, so armband cost is an upper bound for an exhibitor phone
- Compute tier: ${input.computeTier}
- Ladder: ${input.config.sizes.join(', ')} readers (${input.config.role}), API readers only: they are not browsers, never join a show channel and hydrate in the first pass, so read this as table-sync cost per reader, not as phone capacity (MYK9-3208)
- Steady passes after hydration: ${input.config.steadyPasses}, ${input.config.passGapMs / 1_000} s apart
- Idle control: ${input.config.idleControlMs > 0 ? `${input.config.idleControlMs / 1_000} s with no readers, sampled the same way; subtract its rate from the others to see unrelated database activity` : 'skipped'}
- Run it when nothing else is using the project: other traffic is counted in the database cost. Statement time includes waiting, so it is not CPU saved.

## Summary

${summaryTable(input.phases)}

${sections.join('\n\n')}
`;
}
