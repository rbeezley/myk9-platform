import { evaluateLoadResult } from './loadEvaluation';
import { passingG9Observation } from './loadG9Acceptance.fixtures';
import { G9_NORMAL_SCENARIO } from './loadScenario';
import { describe, expect, it } from 'vitest';
import type { LoadRunEvidence } from './loadEvidence';
import { renderLoadStepSummary } from './loadStepSummary';

function evidence(overrides: Partial<LoadRunEvidence['evaluation']>): LoadRunEvidence {
  return {
    scenario: { configuredSessions: 100, configuredRingsideSessions: 6 },
    observation: {
      requestCount: 1000,
      failedRequestCount: 12,
      errorRate: 0.012,
      apiP95Ms: 180,
      scoringWriteP95Ms: 150,
      apiErrorCounts: [{ status: 503, code: 'PGRST003', count: 9 }],
      platform: {
        resourceSampling: { attempts: 14, succeeded: 2, failures: [] },
        connectionSampling: { attempts: 450, succeeded: 450 },
      },
    },
    evaluation: {
      verdict: 'pass',
      passed: true,
      informational: true,
      failures: [],
      integrityFailures: [],
      noVerdictReasons: [],
      notComparableReasons: [],
      ...overrides,
    },
  } as unknown as LoadRunEvidence;
}

describe('step summary', () => {
  it('leads a no-verdict run with NO VERDICT and why', () => {
    const summary = renderLoadStepSummary(
      evidence({
        verdict: 'no-verdict',
        passed: false,
        noVerdictReasons: ['Resource (CPU/IO) sampling covered 14.3% of the window (2 of 14).'],
        notComparableReasons: [],
      })
    );
    expect(summary.split('\n')[0]).toBe('## G9 load rehearsal: NO VERDICT');
    expect(summary).toContain('14.3% of the window');
    expect(summary).toContain('neither a pass nor a threshold failure');
    expect(summary).toContain('| Resource sampling coverage | 14.3% |');
    expect(summary).toContain('| Connection sampling coverage | 100.0% |');
    expect(summary).toContain('PGRST003 (HTTP 503) x9');
    expect(summary).toContain('100 sessions (6 ringside), reduced size');
  });

  it('prints the version the run recorded, never the current constant', () => {
    const older = evidence({});
    older.workloadVersion = 'g9-readers-1';
    expect(renderLoadStepSummary(older)).toContain('| Workload version | g9-readers-1 |');
    const unversioned = evidence({});
    delete unversioned.workloadVersion;
    expect(renderLoadStepSummary(unversioned)).toContain(
      '| Workload version | not recorded (an older run) |'
    );
  });

  it('names the reader cadence mix so runs are never compared across mixes (MYK9-3027)', () => {
    const withMix = evidence({});
    withMix.observation.virtualUserCadenceMix = {
      configuredSubscribedPercent: 80,
      subscribedReaders: 198,
      sixtySecondReaders: 50,
    };
    expect(renderLoadStepSummary(withMix)).toContain(
      '| API reader cadence mix | 80% connected (3 to 5 min): 198 readers connected / 50 readers at 60 s |'
    );
    expect(renderLoadStepSummary(evidence({}))).toContain('unknown (not recorded');
  });

  it('lists failures on a fail and omits the no-verdict banner', () => {
    const summary = renderLoadStepSummary(
      evidence({
        verdict: 'fail',
        passed: false,
        failures: ['Error rate exceeded or was missing.'],
      })
    );
    expect(summary).toContain('## G9 load rehearsal: FAIL');
    expect(summary).toContain('- Error rate exceeded or was missing.');
    expect(summary).not.toContain('NO VERDICT');
  });
});

it('reports start mode separately from measured starts, browser traffic and database waits', () => {
  const run = evidence({});
  const summary = renderLoadStepSummary({
    ...run,
    startMode: 'simultaneous',
    observation: {
      ...run.observation,
      requestTraffic: {
        devices: [{ requests: 3, apiRequests: 2, firstMinuteApiRequests: 1, maxInFlight: 2 }],
        endpoints: { 'rest/dogs': 2 },
        preflightRequests: 1,
        cancelReasons: { aborted: 1 },
        inFlightBySecond: { 10: 2 },
      },
      platform: {
        ...run.observation.platform!,
        databaseActivity: {
          peakActive: 7,
          peakWaiting: 3,
          deltas: { rollbacks: 4, deadlocks: 1, tempFiles: 2, tempBytes: 0, conflicts: 0 },
        },
      },
    },
  });
  expect(summary).toContain('Configured start mode: simultaneous');
  expect(summary).toContain('Session start distribution: missing');
  expect(summary).toContain('CORS preflights excluded: 1');
  expect(summary).toContain('| rest/dogs | 2 | 100% |');
  expect(summary).toContain('Browser cancellations by reason: aborted 1');
  expect(summary).toContain('pooled connection): 3');
  expect(summary).toContain('4 rollbacks, 1 deadlocks, 2 temp files');
  expect(summary).toContain('connection-acquisition failures');
});

it('keeps unavailable telemetry explicit for older runs', () => {
  const summary = renderLoadStepSummary(evidence({}));
  expect(summary).toContain('Configured start mode: not recorded');
  expect(summary).toContain('Browser request traffic: missing');
  expect(summary).toContain('pg_stat_database growth): n/a');
});

it('withholds comparison for a simultaneous dispatch even when starts spread out', () => {
  const base = passingG9Observation();
  const observation = passingG9Observation({
    sessionLifecycle: {
      ...base.sessionLifecycle,
      activityIntervals: base.sessionLifecycle.activityIntervals.map(interval => ({
        ...interval,
        origin: 'browser' as const,
        startedAtMs: 1000 + interval.sequence * 100,
        finishedAtMs: 60000,
      })),
    },
  });
  expect(evaluateLoadResult(G9_NORMAL_SCENARIO, observation).verdict).toBe('pass');
  const evaluation = evaluateLoadResult(G9_NORMAL_SCENARIO, observation, 'simultaneous');
  expect(evaluation.notComparableReasons).toEqual([
    'Configured simultaneous start is not comparable with the ramped G9 contract.',
  ]);
  expect(evaluation.verdict).toBe('not-comparable');
  expect(
    renderLoadStepSummary({ ...evidence({}), evaluation, observation, startMode: 'simultaneous' })
  ).toContain('NOT COMPARABLE');
});
