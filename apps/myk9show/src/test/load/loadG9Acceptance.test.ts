import { describe, expect, it } from 'vitest';
import { evaluateLoadResult, type LoadObservation } from './loadEvaluation';
import { buildLoadEvidence, renderLoadEvidenceMarkdown } from './loadEvidence';
import { G9_CONTRACT, g9ContractMismatches } from './loadG9Contract';
import {
  G9_NORMAL_SCENARIO,
  scenarioRingsideSessionCount,
  scenarioSessionCount,
  type LoadScenario,
} from './loadScenario';
import { scaleScenarioToSessions } from './loadSessionSizing';
import { passingG9Observation } from './loadG9Acceptance.fixtures';
import { renderLoadStepSummary } from './loadStepSummary';
import { verdictFailsJob } from './loadVerdict';

/**
 * Top-level G9 acceptance (MYK9-109 / MYK9-126, owner contract 2026-11-17).
 *
 * Every case runs the whole decision a rehearsal makes: evaluate, then build the
 * evidence that carries the verdict and the supported ceiling. A required metric
 * that is missing or misses its target, or the wrong topology, must yield no PASS
 * and no ceiling, while the diagnostics stay in the evidence.
 */

const GATE_TARGET = {
  mode: 'e2e' as const,
  projectRef: 'approved',
  computeTier: 'Micro',
  gateEligible: true,
};

function decide(observation: LoadObservation, scenario: LoadScenario = G9_NORMAL_SCENARIO) {
  const evaluation = evaluateLoadResult(scenario, observation);
  const evidence = buildLoadEvidence({
    target: GATE_TARGET,
    scenario,
    observation,
    evaluation,
    generatedAt: '2026-12-03T00:00:00.000Z',
  });
  return { evaluation, evidence };
}

/** JSON drops Infinity and NaN to null, which is how a shard artifact arrives. */
function roundTripped(observation: LoadObservation): LoadObservation {
  return JSON.parse(JSON.stringify(observation)) as LoadObservation;
}

function expectWithheld(observation: LoadObservation, scenario?: LoadScenario) {
  const { evaluation, evidence } = decide(observation, scenario);
  expect(evaluation.passed).toBe(false);
  expect(evaluation.verdict).not.toBe('pass');
  expect(evidence.supportedCeiling).toBe('Not established');
  expect(renderLoadEvidenceMarkdown(evidence)).not.toContain('- Result: PASS');
  return { evaluation, evidence };
}

describe('the contract itself', () => {
  it('is the owner-approved 358 / 20 workload with the four blocking targets', () => {
    expect(G9_CONTRACT).toMatchObject({
      totalSessions: 358,
      scoringSessions: 20,
      throughputMinRps: 50,
      apiP95MaxMs: 200,
      scoringWriteP95MaxMs: 200,
      errorRateMax: 0.05,
    });
    expect(g9ContractMismatches(G9_NORMAL_SCENARIO)).toEqual([]);
  });

  it('a complete passing run is the only thing that earns PASS and a ceiling', () => {
    const { evaluation, evidence } = decide(passingG9Observation());
    expect(evaluation).toMatchObject({ passed: true, verdict: 'pass', failures: [] });
    expect(evidence.supportedCeiling).not.toBe('Not established');
  });

  it('page-load p95 is informational: a slow page alone does not withhold the pass', () => {
    const { evaluation } = decide(passingG9Observation({ pageP95Ms: 60_000 }));
    expect(evaluation.passed).toBe(true);
  });
});

describe('a required metric that misses its target withholds PASS and the ceiling', () => {
  it.each([
    ['API p95 at the limit', { apiP95Ms: 200 }, /API p95 200 ms/],
    ['API p95 far over', { apiP95Ms: 99_999 }, /API p95 99999 ms/],
    ['scoring p95 at the limit', { scoringWriteP95Ms: 200 }, /Scoring-write p95 200 ms/],
    ['scoring p95 far over', { scoringWriteP95Ms: 99_999 }, /Scoring-write p95 99999 ms/],
    ['throughput just under', { throughputRps: 49.99 }, /Throughput 49.99 req\/s/],
    ['throughput near zero', { throughputRps: 0.1 }, /Throughput 0.1 req\/s/],
    ['error rate at 5%', { errorRate: 0.05 }, /Error rate 0.05/],
    ['error rate far over', { errorRate: 0.9 }, /Error rate 0.9/],
  ] satisfies Array<[string, Partial<LoadObservation>, RegExp]>)(
    '%s',
    (_name, override, message) => {
      const { evaluation, evidence } = expectWithheld(passingG9Observation(override));
      expect(evaluation.verdict).toBe('fail');
      expect(evaluation.failures.join(' ')).toMatch(message);
      // Diagnostics survive: the measured value is still in the evidence.
      expect(evidence.observation).toMatchObject(override);
    }
  );

  it('reports every missed metric, not only the first', () => {
    const { evaluation } = expectWithheld(
      passingG9Observation({
        apiP95Ms: 500,
        scoringWriteP95Ms: 500,
        throughputRps: 10,
        errorRate: 0.2,
      })
    );
    const failures = evaluation.failures.join(' ');
    for (const metric of [/API p95/, /Scoring-write p95/, /Throughput/, /Error rate/]) {
      expect(failures).toMatch(metric);
    }
  });
});

describe('integrity invariants keep withholding PASS and the ceiling', () => {
  it.each([
    ['queues did not drain', { finalReplicationQueueDepth: 3 }],
    // Dec 19 Small run: three scores parked on devices while every queue read 0 (MYK9-3259).
    ['writes parked as refused with drained queues', { parkedReplicationWrites: 3 }],
    ['queue telemetry incomplete', { queueTelemetryFailures: 1 }],
    ['persistence did not reconcile', { persistedScores: 9 }],
    ['availability below target', { availabilityPercent: 10 }],
    [
      'connections beyond the verified cap',
      { platform: { ...passingG9Observation().platform!, peakConnections: 61 } },
    ],
    ['platform telemetry missing', { platform: undefined }],
  ] satisfies Array<[string, Partial<LoadObservation>]>)('%s', (_name, override) => {
    const { evaluation } = expectWithheld(passingG9Observation(override));
    expect(evaluation.failures.length).toBeGreaterThan(0);
  });

  it('two scorers in one ring is not the contract topology', () => {
    const base = passingG9Observation();
    const { evaluation } = expectWithheld({
      ...base,
      ringsideSessions: base.ringsideSessions + 1,
    });
    expect(evaluation.failures.join(' ')).toMatch(/did not equal the ring count/);
  });
});

describe('a required metric that is missing withholds PASS and the ceiling', () => {
  it.each([
    ['API p95', 'apiP95Ms'],
    ['scoring p95', 'scoringWriteP95Ms'],
    ['throughput', 'throughputRps'],
    ['error rate', 'errorRate'],
  ] as const)('%s missing (no samples)', (_name, field) => {
    for (const missing of [Number.POSITIVE_INFINITY, Number.NaN]) {
      const observation = passingG9Observation({ [field]: missing });
      const { evaluation } = expectWithheld(observation);
      expect(evaluation.failures.join(' ')).toMatch(/\(missing\)/);
      // The same run after the shard artifact's JSON round trip (null).
      expectWithheld(roundTripped(observation));
    }
  });

  it('a field absent from the artifact entirely is missing, not zero', () => {
    const observation = passingG9Observation() as Partial<LoadObservation>;
    delete observation.apiP95Ms;
    delete observation.scoringWriteP95Ms;
    expectWithheld(observation as LoadObservation);
  });
});

describe('the wrong topology withholds PASS and the ceiling', () => {
  it('the earlier 100 / 55 shape is not comparable, even with perfect metrics', () => {
    const { evaluation } = expectWithheld(
      passingG9Observation({ concurrentSessions: 100, ringsideSessions: 55 })
    );
    expect(evaluation.failures.join(' ')).toMatch(/did not match 358/);
  });

  function healthyRung(size: number) {
    const scenario = scaleScenarioToSessions(G9_NORMAL_SCENARIO, size);
    const shape = {
      total: scenarioSessionCount(scenario),
      ringside: scenarioRingsideSessionCount(scenario),
    };
    return { scenario, shape };
  }

  it.each([50, 100, 200])(
    'a healthy reduced %i-session run reads NOT COMPARABLE: no PASS, no ceiling, not a FAIL',
    size => {
      const { scenario, shape } = healthyRung(size);
      const { evaluation, evidence } = expectWithheld(passingG9Observation({}, shape), scenario);
      expect(evaluation.verdict).toBe('not-comparable');
      expect(evaluation.failures).toEqual([]);
      expect(evaluation.notComparableReasons.join(' ')).toMatch(
        /not comparable with the 2026-11-17 G9 contract/
      );
      expect(renderLoadEvidenceMarkdown(evidence)).toContain('- Result: NOT COMPARABLE');
      expect(renderLoadStepSummary(evidence)).toContain('**NOT COMPARABLE.**');
      // A healthy rung does not turn the job red; the ladder keeps its signal.
      expect(verdictFailsJob(evaluation.verdict)).toBe(false);
    }
  );

  it('a reduced run that misses a threshold still reads FAIL', () => {
    const { scenario, shape } = healthyRung(200);
    const { evaluation } = expectWithheld(passingG9Observation({ apiP95Ms: 900 }, shape), scenario);
    expect(evaluation.verdict).toBe('fail');
    expect(evaluation.failures.join(' ')).toMatch(/API p95 900 ms/);
    expect(verdictFailsJob(evaluation.verdict)).toBe(true);
  });

  it('a scenario whose targets were loosened is not the contract', () => {
    const loosened: LoadScenario = {
      ...G9_NORMAL_SCENARIO,
      targets: { ...G9_NORMAL_SCENARIO.targets, apiP95Ms: 100_000, throughputMin: 0 },
    };
    const { evaluation } = expectWithheld(passingG9Observation({ apiP95Ms: 5_000 }), loosened);
    expect(evaluation.notComparableReasons.join(' ')).toMatch(
      /looser than the 2026-11-17 G9 contract/
    );
  });

  it('a simultaneous browser start cannot claim the ramped contract', () => {
    const base = passingG9Observation();
    const lifecycle = base.sessionLifecycle!;
    const together: LoadObservation = {
      ...base,
      sessionLifecycle: {
        ...lifecycle,
        activityIntervals: lifecycle.activityIntervals.map(interval => ({
          ...interval,
          origin: 'browser' as const,
        })),
      },
    };
    const { evaluation } = expectWithheld(together);
    expect(evaluation.verdict).toBe('not-comparable');
    expect(evaluation.notComparableReasons.join(' ')).toMatch(/simultaneous-start scenario/);
  });

  it('a missing or NaN target counts as looser, never as the contract', () => {
    for (const throughputMin of [Number.NaN, undefined as unknown as number]) {
      const broken: LoadScenario = {
        ...G9_NORMAL_SCENARIO,
        targets: { ...G9_NORMAL_SCENARIO.targets, throughputMin },
      };
      expect(g9ContractMismatches(broken).join(' ')).toMatch(/looser than/);
      expectWithheld(passingG9Observation(), broken);
    }
  });

  it('only FAIL and NO VERDICT turn the job red', () => {
    expect(verdictFailsJob('fail')).toBe(true);
    expect(verdictFailsJob('no-verdict')).toBe(true);
    expect(verdictFailsJob('not-comparable')).toBe(false);
    expect(verdictFailsJob('pass')).toBe(false);
  });
});

function withShard(
  index: number,
  change: Partial<LoadObservation['generator']['shards'][number]>
): LoadObservation {
  const observation = passingG9Observation();
  return {
    ...observation,
    generator: {
      shards: observation.generator.shards.map(shard =>
        shard.shardIndex === index ? { ...shard, ...change } : shard
      ),
    },
  };
}

describe('the generator must not be saturated (MYK9-126 headroom)', () => {
  it('a saturated runner withholds PASS and the ceiling', () => {
    const { evaluation } = expectWithheld(withShard(3, { hostCpuP95Percent: 97 }));
    expect(evaluation.failures.join(' ')).toMatch(/Generator saturation/);
  });

  it('browser-control coverage under 80% withholds PASS and the ceiling', () => {
    const observation = withShard(0, {
      browserControlAttempts: 79,
      browserControlSamples: 79,
      browserControlAttemptCoveragePercent: 79,
    });
    const { evaluation } = expectWithheld(observation);
    expect(evaluation.failures.join(' ')).toMatch(/generator evidence was missing or incomplete/);
  });
});
