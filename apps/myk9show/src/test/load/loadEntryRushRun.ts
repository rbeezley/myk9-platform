/**
 * Entry-rush run configuration and per-runner summary (MYK9-3024, PR 2 of 3).
 *
 * The spec (entry-rush.spec.ts) reads one runner's share from the environment, drives it, and
 * writes the results and ledger as a JSON artifact. PR 3b aggregates the artifacts,
 * runs reconciliation (scripts/entry-rush-fixture.ts reconcile) and evaluates the step.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { RushSessionResult } from './loadEntryRushExhibitor';
import type { RushLedgerEntry } from './loadEntryRushReconcile';
import {
  RUSH_MAX_CONTEXTS_PER_RUNNER,
  RUSH_RAMP_MS,
  type RushArrivalMode,
  assertRushStep,
  percentile,
  type RushOperation,
  type RushShard,
  type RushTiming,
} from './loadEntryRushScenario';
import type { RushStep } from './loadEntryRush';
import { resolveRushDelivery, type RushWebhookDelivery } from './loadEntryRushHosted';
import { loadClassBundleOn } from './loadWorkloadVersion';

export interface RushRunConfig {
  readonly delivery: RushWebhookDelivery;
  readonly step: RushStep;
  readonly arrival: RushArrivalMode;
  readonly shard: RushShard;
  readonly runId: string;
  readonly startAtMs: number;
  readonly password: string;
  readonly contextLimit: number;
}

/** How late a runner may reach the shared start before it refuses (same rule as G9). */
const MAX_START_LATENESS_MS = 5_000;
/** A local run's default wait: a together run signs everyone in before the start. */
const LOCAL_RAMP_LEAD_MS = 5_000;
const LOCAL_TOGETHER_LEAD_MS = 120_000;

function integer(env: NodeJS.ProcessEnv, key: string, fallback?: number): number {
  const raw = env[key];
  if (raw === undefined || raw === '') {
    if (fallback !== undefined) return fallback;
    throw new Error(`${key} is required for the entry rush.`);
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value)) throw new Error(`${key} must be an integer.`);
  return value;
}

/**
 * One runner's share. A single local runner needs only RUSH_STEP and the password; the shared
 * start defaults to a few seconds from now. The Stripe key must be a sandbox key: anything else
 * stops the run before a browser opens.
 */
export function rushRunFromEnv(
  env: NodeJS.ProcessEnv,
  nowMs = Date.now(),
  hosted = false
): RushRunConfig {
  const step = integer(env, 'RUSH_STEP');
  assertRushStep(step);
  const count = integer(env, 'RUSH_SHARD_COUNT', 1);
  const index = integer(env, 'RUSH_SHARD_INDEX', 0);
  if (count < 1 || index < 0 || index >= count) {
    throw new Error(`Rush shard ${index} of ${count} is out of range.`);
  }
  const runId = env.RUSH_RUN_ID ?? `local-${nowMs}`;
  if (!/^[A-Za-z0-9._-]{1,100}$/.test(runId)) throw new Error('RUSH_RUN_ID is invalid.');
  const arrival = env.RUSH_ARRIVAL || 'ramp';
  if (arrival !== 'ramp' && arrival !== 'together') {
    throw new Error('RUSH_ARRIVAL must be "ramp" or "together".');
  }
  const startAtMs = integer(
    env,
    'RUSH_START_AT',
    nowMs + (arrival === 'together' ? LOCAL_TOGETHER_LEAD_MS : LOCAL_RAMP_LEAD_MS)
  );
  if (startAtMs <= 0) throw new Error('RUSH_START_AT must be a Unix time in milliseconds.');
  if (nowMs - startAtMs > MAX_START_LATENESS_MS) {
    throw new Error(`This runner missed the shared start by ${nowMs - startAtMs} ms; refusing.`);
  }
  // Local runs deliver each checkout's webhook themselves; hosted runs let Stripe deliver to the
  // registered endpoint, which the spec proves first. The target decides, never the operator.
  const delivery = resolveRushDelivery(env.RUSH_WEBHOOK_DELIVERY, hosted);
  const key = env.STRIPE_TEST_SECRET_KEY?.trim();
  if (!key || !key.startsWith('sk_test_')) {
    throw new Error('STRIPE_TEST_SECRET_KEY must be a Stripe sandbox (sk_test_) key.');
  }
  // The runner signs each checkout.session.completed itself; without the secret every payment
  // would be taken on Stripe and then never fulfilled.
  if (delivery === 'runner' && !env.MYK9_E2E_STRIPE_WEBHOOK_SECRET?.trim()) {
    throw new Error(
      'MYK9_E2E_STRIPE_WEBHOOK_SECRET is required: the runner delivers the webhooks.'
    );
  }
  const password = env.RUSH_EXHIBITOR_PASSWORD;
  if (!password) throw new Error('RUSH_EXHIBITOR_PASSWORD is required.');
  const contextLimit = integer(env, 'RUSH_CONTEXT_LIMIT', RUSH_MAX_CONTEXTS_PER_RUNNER);
  if (contextLimit < 1) throw new Error('RUSH_CONTEXT_LIMIT must be at least 1.');
  if (arrival === 'together' && Math.ceil(step / count) > contextLimit) {
    throw new Error(
      `Step ${step} cannot arrive together on ${count} runner(s) holding ${contextLimit} each.`
    );
  }
  return {
    delivery,
    step,
    arrival,
    shard: { index, count },
    runId,
    startAtMs,
    password,
    contextLimit,
  };
}

export interface RushArrival {
  readonly exhibitorNumber: number;
  readonly plannedAtMs: number;
  readonly startedAtMs: number;
  /** Together arrivals only: signed in and on the show page when the start came. */
  readonly ready?: boolean;
}

export interface RushShardArtifact {
  readonly schemaVersion: 1;
  readonly runId: string;
  readonly step: RushStep;
  /** Absent means `ramp`. */
  readonly arrival?: RushArrivalMode;
  readonly shard: RushShard;
  readonly startAtMs: number;
  readonly rampMs: number;
  readonly sessionsPlanned: number;
  readonly sessionsEnded: number;
  readonly startLagP95Ms: number | null;
  /** Every flow's planned and actual start, so the aggregate can compute the achieved rate. */
  readonly arrivals: readonly RushArrival[];
  readonly timings: readonly RushTiming[];
  readonly operations: readonly RushOperation[];
  readonly ledger: readonly RushLedgerEntry[];
  /** MYK9-3244: whether the app this shard drove was built with the class bundle on. */
  readonly classBundle?: boolean;
}

export function buildRushShardArtifact(
  config: RushRunConfig,
  sessionsPlanned: number,
  results: readonly RushSessionResult[]
): RushShardArtifact {
  return {
    schemaVersion: 1,
    runId: config.runId,
    step: config.step,
    arrival: config.arrival,
    shard: config.shard,
    startAtMs: config.startAtMs,
    rampMs: config.arrival === 'together' ? 0 : RUSH_RAMP_MS[config.step],
    sessionsPlanned,
    sessionsEnded: results.length,
    startLagP95Ms: percentile(
      results.map(result => result.startedAtMs - result.plannedAtMs),
      95
    ),
    arrivals: results.map(({ exhibitorNumber, plannedAtMs, startedAtMs, ready }) => ({
      exhibitorNumber,
      plannedAtMs,
      startedAtMs,
      ...(ready === undefined ? {} : { ready }),
    })),
    timings: results.flatMap(result => result.timings),
    operations: results.flatMap(result => result.operations),
    ledger: results.map(result => result.ledger),
    classBundle: loadClassBundleOn(),
  };
}

/** Writes the artifact and the bare ledger (what `entry-rush-fixture.ts reconcile` reads). */
export function writeRushShardArtifact(
  artifact: RushShardArtifact,
  directory = join(process.cwd(), 'test-results', 'load')
): { artifactPath: string; ledgerPath: string } {
  mkdirSync(directory, { recursive: true });
  const base = `entry-rush-${artifact.runId}-step${artifact.step}-shard${artifact.shard.index}`;
  const artifactPath = join(directory, `${base}.json`);
  const ledgerPath = join(directory, `${base}.ledger.json`);
  writeFileSync(artifactPath, JSON.stringify(artifact, null, 2));
  writeFileSync(ledgerPath, JSON.stringify(artifact.ledger, null, 2));
  return { artifactPath, ledgerPath };
}
