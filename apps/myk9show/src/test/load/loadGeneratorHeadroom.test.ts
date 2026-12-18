import { describe, expect, it } from 'vitest';
import { buildSessionAssignments } from './loadAssignments';
import {
  generationOptionsFor,
  MAX_BROWSER_CONTEXTS_PER_RUNNER,
  planGeneration,
} from './loadGenerationPlan';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { G9_CONTRACT } from './loadG9Contract';
import { G9_NORMAL_SCENARIO, scenarioSessionCount } from './loadScenario';
import { G9_SESSION_SIZES, scaleScenarioToSessions } from './loadSessionSizing';
import { DISTRIBUTED_G9_SHARD_COUNT, selectShardAssignments } from './loadShard';

/**
 * MYK9-126 generator headroom: the unchanged 358 / 20 workload spread across
 * the free runners must leave every runner inside the browser-context budget
 * measured healthy, and a shard over that budget must refuse to start.
 */

function perRunnerBrowserContexts(size: number): number[] {
  const assignments = buildSessionAssignments(scaleScenarioToSessions(G9_NORMAL_SCENARIO, size));
  return Array.from({ length: DISTRIBUTED_G9_SHARD_COUNT }, (_, index) => {
    const shard = selectShardAssignments(assignments, { index, count: DISTRIBUTED_G9_SHARD_COUNT });
    return planGeneration(shard, {
      browserReaderSample: 1,
      maxBrowserSessions: MAX_BROWSER_CONTEXTS_PER_RUNNER,
    }).browser.length;
  });
}

describe('generator headroom across the free runners', () => {
  it('spreads the unchanged contract workload, not a reduced one', () => {
    expect(scenarioSessionCount(G9_NORMAL_SCENARIO)).toBe(G9_CONTRACT.totalSessions);
    const assignments = buildSessionAssignments(G9_NORMAL_SCENARIO);
    const placed = Array.from({ length: DISTRIBUTED_G9_SHARD_COUNT }, (_, index) =>
      selectShardAssignments(assignments, { index, count: DISTRIBUTED_G9_SHARD_COUNT })
    ).flat();
    expect(placed).toHaveLength(G9_CONTRACT.totalSessions);
    expect(new Set(placed.map(assignment => assignment.sequence)).size).toBe(placed.length);
  });

  it.each(G9_SESSION_SIZES)('keeps every runner within the context budget at %i sessions', size => {
    const contexts = perRunnerBrowserContexts(size);
    expect(Math.max(...contexts)).toBeLessThanOrEqual(MAX_BROWSER_CONTEXTS_PER_RUNNER);
    // Every runner still drives at least one real browser.
    expect(Math.min(...contexts)).toBeGreaterThanOrEqual(1);
  });

  it('fails closed before opening contexts when a runner would be over budget', () => {
    // The old four-runner topology: about 90 sessions each, far past the budget.
    const assignments = buildSessionAssignments(G9_NORMAL_SCENARIO);
    const crowded = selectShardAssignments(assignments, { index: 0, count: 4 });
    expect(() =>
      planGeneration(crowded, {
        browserReaderSample: 1,
        maxBrowserSessions: MAX_BROWSER_CONTEXTS_PER_RUNNER,
      })
    ).toThrow(/Generator headroom/);
  });

  it('a distributed shard gets the budget; a local or smoke run does not', () => {
    const shard = { index: 0, count: DISTRIBUTED_G9_SHARD_COUNT };
    expect(generationOptionsFor(shard)).toEqual({
      browserReaderSample: 1,
      browserReaderSamplePerKind: true,
      maxBrowserSessions: MAX_BROWSER_CONTEXTS_PER_RUNNER,
    });
    expect(generationOptionsFor(undefined).maxBrowserSessions).toBeUndefined();
    // A smoke run keeps one reader virtual so the fleet is exercised.
    expect(generationOptionsFor(undefined).browserReaderSamplePerKind).toBeUndefined();
    // The options a shard really gets refuse an over-budget runner.
    const crowded = selectShardAssignments(buildSessionAssignments(G9_NORMAL_SCENARIO), {
      index: 0,
      count: 4,
    });
    expect(() => planGeneration(crowded, generationOptionsFor(shard))).toThrow(
      /Generator headroom/
    );
  });

  it('the browser runner plans with those options, not its own', () => {
    const runner = readFileSync(resolve(__dirname, 'loadBrowserRunner.ts'), 'utf8');
    const calls = [...runner.matchAll(/planGeneration\(([^)]*\)?)\)/g)].map(match => match[1]);
    expect(calls).toEqual(['assignments, generationOptionsFor(options.shard)']);
  });

  it('the budget sits at the density measured healthy, not above it', () => {
    // Run 39390552156: 6-8 contexts per runner, host CPU p95 43-47%. Raising
    // the budget needs a new measured run, not an edit here.
    expect(MAX_BROWSER_CONTEXTS_PER_RUNNER).toBe(8);
    expect(Math.max(...perRunnerBrowserContexts(G9_CONTRACT.totalSessions))).toBe(8);
  });
});
