import type { PlatformObservation } from './loadEvaluation';
import { renderDatabaseCost } from './loadStatementCost';
import type { VirtualUserRole } from './loadVirtualUser';

/**
 * Idle probe (MYK9-3200): one to five API readers against the project while nothing else
 * runs, so an efficiency fix can be measured in minutes instead of by a saturating
 * rehearsal. Pure helpers only; `scripts/run-load-probe.ts` does the network work.
 */

export const PROBE_MIN_SESSIONS = 1;
export const PROBE_MAX_SESSIONS = 5;
export const PROBE_MAX_STEADY_PASSES = 10;
export const PROBE_MIN_PASS_GAP_MS = 5_000;
export const PROBE_MAX_PASS_GAP_MS = 60_000;

export type ProbeRole = VirtualUserRole | 'mixed';

export interface ProbeConfig {
  sessions: number;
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

export function parseProbeConfig(env: NodeJS.ProcessEnv): ProbeConfig {
  const role = env.LOAD_PROBE_ROLE ?? 'mixed';
  if (role !== 'exhibitor' && role !== 'secretary' && role !== 'mixed') {
    throw new Error('LOAD_PROBE_ROLE must be exhibitor, secretary or mixed.');
  }
  return {
    sessions: integerInRange(env, 'LOAD_PROBE_SESSIONS', 1, PROBE_MIN_SESSIONS, PROBE_MAX_SESSIONS),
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

/** Mixed alternates, exhibitor first, so one session is an exhibitor (the common reader). */
export function probeRoles(config: Pick<ProbeConfig, 'sessions' | 'role'>): VirtualUserRole[] {
  return Array.from({ length: config.sessions }, (_, index) =>
    config.role === 'mixed' ? (index % 2 === 0 ? 'exhibitor' : 'secretary') : config.role
  );
}

export interface ProbePhaseResult {
  label: string;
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

export function renderProbeEvidence(input: {
  generatedAt: string;
  computeTier: string;
  config: ProbeConfig;
  roles: readonly VirtualUserRole[];
  phases: readonly ProbePhaseResult[];
}): string {
  const reasons = probeInvalidReasons(input.phases);
  const result =
    reasons.length === 0
      ? 'valid'
      : `INVALID: ${reasons.join('; ')}; the costs below are not comparable`;
  const sections = input.phases.map(phase => {
    const perPass = phase.passes > 0 ? phase.requests / phase.passes : Number.NaN;
    return `## ${phase.label}

- Reader passes / requests / failed / rows: ${phase.passes} / ${phase.requests} / ${phase.failedRequests} / ${phase.rows}
- Requests per pass: ${Number.isFinite(perPass) ? Math.round(perPass * 10) / 10 : 'n/a'}
- Window: ${Math.round(phase.windowMs / 100) / 10} s
- Peak connections (lower bound): ${phase.platform.observedPeakConnections ?? 'missing'}

${renderDatabaseCost({
  platform: phase.platform,
  sessions: input.config.sessions,
  windowMs: phase.platform.statementWindowMs,
  heading: '### Database cost',
})}`;
  });
  return `# MYK9-3200 idle probe evidence

- Result: ${result}
- Generated: ${input.generatedAt}
- Compute tier: ${input.computeTier}
- Sessions: ${input.config.sessions} (${input.roles.join(', ')})
- Steady passes after hydration: ${input.config.steadyPasses}, ${input.config.passGapMs / 1_000} s apart
- Run it when nothing else is using the project: other traffic is counted in the database cost.

${sections.join('\n\n')}
`;
}
