/**
 * Reports the highest entry-rush step a compute size held (MYK9-3024).
 *
 *   pnpm exec tsx scripts/entry-rush-capacity.ts <entry-rush-result.json>...
 *
 * Pass one saved result per step for ONE compute tier (the `rush-evidence` artifact of each
 * dispatch). Two results for the same step, or results from two tiers, are refused instead of
 * letting input order decide.
 */
import { readFileSync } from 'node:fs';
import { renderRushCapacity, type RushStepResult } from '../src/test/load/loadEntryRushAggregate';

try {
  const paths = process.argv.slice(2);
  if (paths.length === 0) throw new Error('Usage: entry-rush-capacity.ts <result.json>...');
  const results = paths.map(path => JSON.parse(readFileSync(path, 'utf8')) as RushStepResult);
  console.log(renderRushCapacity(results));
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
