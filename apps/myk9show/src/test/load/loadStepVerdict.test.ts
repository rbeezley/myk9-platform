import { describe, expect, it } from 'vitest';
import { evaluateStepVerdict, STEP_CRITERIA } from './loadStepVerdict';

type Observation = Parameters<typeof evaluateStepVerdict>[0];

function passing(): Observation {
  return {
    errorRate: 0.002,
    apiP95Ms: 350,
    scoringWriteP95Ms: 293,
    platform: { peakCpuPercent: 40.6 } as Observation['platform'],
    apiErrorCounts: [],
    sessionLifecycle: {
      startedWorkflows: 50,
      completedWorkflows: 50,
    } as Observation['sessionLifecycle'],
  };
}

describe('step verdict', () => {
  it('passes a healthy step', () => {
    expect(evaluateStepVerdict(passing())).toEqual({ passed: true, failures: [] });
  });

  it.each([
    ['error rate', { errorRate: 0.01 }, 'Error rate'],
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
  ])('fails on %s at its limit', (_name, override, expected) => {
    const verdict = evaluateStepVerdict({ ...passing(), ...override });
    expect(verdict.passed).toBe(false);
    expect(verdict.failures.join(' ')).toContain(expected);
  });

  it('counts only statement timeouts, not other error codes', () => {
    const verdict = evaluateStepVerdict({
      ...passing(),
      apiErrorCounts: [{ status: 503, code: 'PGRST003', count: 9 }],
    });
    expect(verdict.passed).toBe(true);
  });

  it('treats missing numbers as a miss, never a pass', () => {
    const verdict = evaluateStepVerdict({
      ...passing(),
      errorRate: Number.NaN,
      apiP95Ms: null as unknown as number,
      platform: undefined,
      sessionLifecycle: undefined as unknown as Observation['sessionLifecycle'],
    });
    expect(verdict.passed).toBe(false);
    expect(verdict.failures).toHaveLength(4);
    expect(verdict.failures.join(' ')).toContain('missing');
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
