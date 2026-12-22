/**
 * Judges one entry-rush step from the shard artifacts every runner wrote (MYK9-3024).
 *
 *   pnpm exec tsx scripts/entry-rush-aggregate.ts <shard-dir> <reconcile.json> <compute-tier> [platform.json]
 *
 * <reconcile.json> is the report `entry-rush-fixture.ts reconcile` writes when
 * RUSH_RECONCILE_OUT is set: its violations plus a fingerprint of the ledgers it checked, which
 * must match these shards' ledgers. Writes
 * `entry-rush-result.json` and `entry-rush-evidence.md` next to the shards, prints the evidence,
 * and exits 1 when the step failed or the set is not one complete run.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  aggregateRushStep,
  renderRushEvidence,
  rushPlatformLines,
} from '../src/test/load/loadEntryRushAggregate';
import { readUsablePlatformArtifact } from '../src/test/load/loadPlatformArtifact';
import { renderDatabaseCost } from '../src/test/load/loadStatementCost';
import type { RushReconcileReport } from '../src/test/load/loadEntryRushReconcile';
import type { RushShardArtifact } from '../src/test/load/loadEntryRushRun';

function isReconcileReport(value: unknown): value is RushReconcileReport {
  if (typeof value !== 'object' || value === null) return false;
  const report = value as Record<string, unknown>;
  return (
    typeof report.ledgerFingerprint === 'string' &&
    Number.isInteger(report.exhibitors) &&
    Array.isArray(report.violations) &&
    report.violations.every(item => typeof item === 'string')
  );
}

function main(): number {
  const [dir, reconcilePath, computeTier, platformPath] = process.argv.slice(2);
  if (!dir || !reconcilePath || !computeTier) {
    console.error(
      'Usage: entry-rush-aggregate.ts <shard-dir> <reconcile.json> <compute-tier> [platform.json]'
    );
    return 2;
  }
  const files = readdirSync(dir).filter(
    name => /^entry-rush-.*-shard\d+\.json$/.test(name) && !name.endsWith('.ledger.json')
  );
  const artifacts = files.map(
    name => JSON.parse(readFileSync(join(dir, name), 'utf8')) as RushShardArtifact
  );
  const report: unknown = JSON.parse(readFileSync(reconcilePath, 'utf8'));
  if (!isReconcileReport(report)) {
    throw new Error(
      `${reconcilePath} is not a reconcile report (run reconcile with RUSH_RECONCILE_OUT).`
    );
  }
  // Read through the existing run-identity validation: another run's telemetry never counts.
  let unavailable = 'no platform artifact was given';
  const sampled = platformPath
    ? readUsablePlatformArtifact(
        platformPath,
        { runId: artifacts[0]?.runId ?? '', startAtMs: artifacts[0]?.startAtMs ?? 0 },
        reason => {
          unavailable = reason;
        }
      )
    : undefined;
  const platform = rushPlatformLines(sampled?.platform, unavailable);
  const databaseCost = renderDatabaseCost({
    platform: sampled?.platform,
    sessions: artifacts[0]?.step ?? 0,
    windowMs: sampled?.platform.statementWindowMs,
    heading: '### Database cost',
  });
  const result = aggregateRushStep(artifacts, report, computeTier, platform, databaseCost);
  const markdown = renderRushEvidence(result);
  writeFileSync(join(dir, 'entry-rush-result.json'), JSON.stringify(result, null, 2));
  writeFileSync(join(dir, 'entry-rush-evidence.md'), markdown);
  console.log(markdown);
  return result.evaluation.pass ? 0 : 1;
}

try {
  process.exitCode = main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
