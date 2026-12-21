import { describe, expect, it } from 'vitest';
import { evaluateStepVerdict, STEP_CRITERIA } from './loadStepVerdict';

type Observation = Parameters<typeof evaluateStepVerdict>[0];
const OK: Parameters<typeof evaluateStepVerdict>[1] = {
  verdict: 'fail',
  noVerdictReasons: [],
  integrityFailures: [],
};

function passing(): Observation {
  return {
    requestCount: 10_000,
    failedRequestCount: 20,
    apiP95Ms: 350,
    scoringWriteP95Ms: 293,
    platform: { peakCpuPercent: 40.6 } as Observation['platform'],
    apiErrorCounts: [],
    finalReplicationQueueDepth: 0,
    parkedReplicationWrites: 0,
    queueTelemetryFailures: 0,
    expectedPersistedScores: 25,
    persistedScores: 25,
    persistenceFailures: [],
    persistenceVerifications: [],
    sessionLifecycle: {
      startedWorkflows: 50,
      completedWorkflows: 50,
    } as Observation['sessionLifecycle'],
  };
}

describe('step verdict', () => {
  it('passes a healthy step', () => {
    expect(evaluateStepVerdict(passing(), OK)).toEqual({ passed: true, failures: [] });
  });

  it.each([
    ['error rate', { failedRequestCount: 100 }, 'Error rate'],
    ['API p95', { apiP95Ms: 1000 }, 'API p95'],
    ['scoring p95', { scoringWriteP95Ms: 1500 }, 'Scoring-write p95'],
    [
      'database CPU',
      { platform: { peakCpuPercent: 80 } as Observation['platform'] },
      'Database CPU',
    ],
    [
      'statement timeouts',
      { apiErrorCounts: [{ status: 500, code: '57014', count: 2 }] },
      '2 statement timeouts',
    ],
    [
      'workflow completion',
      {
        sessionLifecycle: {
          startedWorkflows: 100,
          completedWorkflows: 94,
        } as Observation['sessionLifecycle'],
      },
      'Workflow completion 94.0%',
    ],
    [
      'an undrained queue',
      { finalReplicationQueueDepth: 1 },
      'Final replication queue depth was 1',
    ],
    ['a parked write', { parkedReplicationWrites: 1 }, 'Parked writes was 1'],
    ['queue telemetry failures', { queueTelemetryFailures: 2 }, 'Queue telemetry failures was 2'],
    [
      'a missing queue depth',
      { finalReplicationQueueDepth: undefined as unknown as number },
      'Final replication queue depth is missing',
    ],
    [
      'a non-finite parked count',
      { parkedReplicationWrites: Number.NaN },
      'Parked writes is missing',
    ],
    [
      'unsent scores (9 of 10)',
      { expectedPersistedScores: 10, persistedScores: 9 },
      'did not reconcile',
    ],
  ])('fails on %s at its limit', (_name, override, expected) => {
    const verdict = evaluateStepVerdict({ ...passing(), ...override }, OK);
    expect(verdict.passed).toBe(false);
    expect(verdict.failures.join(' ')).toContain(expected);
  });

  it('counts only statement timeouts, not other error codes', () => {
    const verdict = evaluateStepVerdict(
      { ...passing(), apiErrorCounts: [{ status: 503, code: 'PGRST003', count: 9 }] },
      OK
    );
    expect(verdict.passed).toBe(true);
  });

  it('treats missing numbers as a miss, never a pass', () => {
    const verdict = evaluateStepVerdict(
      {
        ...passing(),
        requestCount: 0,
        apiP95Ms: null as unknown as number,
        platform: undefined,
        sessionLifecycle: undefined as unknown as Observation['sessionLifecycle'],
      },
      OK
    );
    expect(verdict.passed).toBe(false);
    expect(verdict.failures).toHaveLength(4);
    expect(verdict.failures.join(' ')).toContain('missing');
  });

  it('does not let failed workflows fail the request error rate', () => {
    // 0.2% of requests failed; workflow failures are judged by completion, not here.
    const verdict = evaluateStepVerdict(
      {
        ...passing(),
        sessionLifecycle: {
          startedWorkflows: 100,
          completedWorkflows: 96,
        } as Observation['sessionLifecycle'],
      },
      OK
    );
    expect(verdict.passed).toBe(true);
  });

  it('refuses a step the evaluator could not judge, or that has no evaluation at all', () => {
    const thin = evaluateStepVerdict(passing(), {
      verdict: 'no-verdict',
      noVerdictReasons: ['Resource sampling covered 12% (need 80%).'],
      integrityFailures: [],
    });
    expect(thin.passed).toBe(false);
    expect(thin.failures.join(' ')).toContain('Telemetry coverage was too thin');
    expect(thin.failures.join(' ')).toContain('12%');
    // Reported as `fail` (a stricter G9 threshold was also missed) but with thin telemetry.
    const labelled = evaluateStepVerdict(passing(), {
      verdict: 'fail',
      noVerdictReasons: ['Resource sampling covered 12% (need 80%).'],
      integrityFailures: [],
    });
    expect(labelled.passed).toBe(false);
    expect(labelled.failures.join(' ')).toContain('Telemetry coverage was too thin');
    const none = evaluateStepVerdict(passing());
    expect(none.passed).toBe(false);
    expect(none.failures.join(' ')).toContain('no evaluation');
  });

  it('stops on evidence-integrity failures even when every threshold looks healthy', () => {
    for (const message of [
      'Postgres restarted during the run (before a, after b): no numbers.',
      'Required platform telemetry was missing.',
      'Shard windows diverged.',
    ]) {
      const verdict = evaluateStepVerdict(passing(), {
        verdict: 'fail',
        noVerdictReasons: [],
        integrityFailures: [message],
      });
      expect(verdict.passed).toBe(false);
      expect(verdict.failures.join(' ')).toContain('Measurements were not valid');
    }
    const older = evaluateStepVerdict(passing(), {
      verdict: 'pass',
      noVerdictReasons: [],
    } as never);
    expect(older.passed).toBe(false);
  });

  it('refuses an HTTP 500 with no readable code, since a timeout cannot be ruled out', () => {
    const verdict = evaluateStepVerdict(
      { ...passing(), apiErrorCounts: [{ status: 500, code: 'none', count: 1 }] },
      OK
    );
    expect(verdict.passed).toBe(false);
    expect(verdict.failures.join(' ')).toContain('no readable error code');
  });

  it('treats absent error-code evidence as a miss, not zero timeouts', () => {
    const verdict = evaluateStepVerdict({ ...passing(), apiErrorCounts: undefined }, OK);
    expect(verdict.passed).toBe(false);
    expect(verdict.failures.join(' ')).toContain('Error-code evidence is missing');
  });

  it('keeps the owner-set limits', () => {
    expect(STEP_CRITERIA).toEqual({
      errorRateMax: 0.01,
      apiP95MaxMs: 1000,
      scoringWriteP95MaxMs: 1000,
      peakCpuMaxPercent: 80,
      workflowCompletionMin: 0.95,
    });
  });
});
