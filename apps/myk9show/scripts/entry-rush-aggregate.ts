/**
 * Judges one entry-rush step from the shard artifacts every runner wrote (MYK9-3024).
 *
 *   pnpm exec tsx scripts/entry-rush-aggregate.ts <shard-dir> <reconcile.json> <compute-tier> [platform.txt]
 *
 * <reconcile.json> is the violation list `entry-rush-fixture.ts reconcile` writes when
 * RUSH_RECONCILE_OUT is set (an empty array is a clean database). Writes
 * `entry-rush-result.json` and `entry-rush-evidence.md` next to the shards, prints the evidence,
 * and exits 1 when the step failed or the set is not one complete run.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { aggregateRushStep, renderRushEvidence } from '../src/test/load/loadEntryRushAggregate';
import type { RushShardArtifact } from '../src/test/load/loadEntryRushRun';

function main(): number {
  const [dir, reconcilePath, computeTier, platformPath] = process.argv.slice(2);
  if (!dir || !reconcilePath || !computeTier) {
    console.error(
      'Usage: entry-rush-aggregate.ts <shard-dir> <reconcile.json> <compute-tier> [platform.txt]'
    );
    return 2;
  }
  const files = readdirSync(dir).filter(
    name => /^entry-rush-.*-shard\d+\.json$/.test(name) && !name.endsWith('.ledger.json')
  );
  const artifacts = files.map(
    name => JSON.parse(readFileSync(join(dir, name), 'utf8')) as RushShardArtifact
  );
  const violations: unknown = JSON.parse(readFileSync(reconcilePath, 'utf8'));
  if (!Array.isArray(violations) || violations.some(item => typeof item !== 'string')) {
    throw new Error(`${reconcilePath} is not a list of violation strings.`);
  }
  const platform =
    platformPath && existsSync(platformPath)
      ? readFileSync(platformPath, 'utf8').split('\n').filter(Boolean)
      : [];
  const result = aggregateRushStep(artifacts, violations as string[], computeTier, platform);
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
