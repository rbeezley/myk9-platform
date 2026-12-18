import { describe, expect, it } from 'vitest';
import type { PlatformObservation } from './loadEvaluation';
import {
  probeTarget,
  PROBE_DB_HOST,
  parseProbeConfig,
  probeFailedRequests,
  probeInvalidReasons,
  probeRoles,
  renderProbeEvidence,
  type ProbePhaseResult,
} from './loadProbe';

describe('parseProbeConfig', () => {
  it('defaults to one mixed reader with a 30 s idle control', () => {
    expect(parseProbeConfig({})).toEqual({
      sizes: [1],
      idleControlMs: 30_000,
      steadyPasses: 3,
      passGapMs: 20_000,
      role: 'mixed',
    });
  });

  it('accepts the whole ladder and every other override within range', () => {
    expect(
      parseProbeConfig({
        LOAD_PROBE_SIZES: '1,10,25,50,100',
        LOAD_PROBE_IDLE_CONTROL_MS: '0',
        LOAD_PROBE_STEADY_PASSES: '10',
        LOAD_PROBE_PASS_GAP_MS: '5000',
        LOAD_PROBE_ROLE: 'secretary',
      })
    ).toEqual({
      sizes: [1, 10, 25, 50, 100],
      idleControlMs: 0,
      steadyPasses: 10,
      passGapMs: 5_000,
      role: 'secretary',
    });
  });

  it.each([
    ['LOAD_PROBE_SIZES', '0'],
    ['LOAD_PROBE_SIZES', '101'],
    ['LOAD_PROBE_SIZES', '2.5'],
    ['LOAD_PROBE_SIZES', '10,1'],
    ['LOAD_PROBE_SIZES', '10,10'],
    ['LOAD_PROBE_IDLE_CONTROL_MS', '5000'],
    ['LOAD_PROBE_STEADY_PASSES', '11'],
    ['LOAD_PROBE_PASS_GAP_MS', '100'],
    ['LOAD_PROBE_ROLE', 'judge'],
  ])('refuses %s=%s', (name, value) => {
    expect(() => parseProbeConfig({ [name]: value })).toThrow(name);
  });
});

describe('probeTarget', () => {
  const ref = 'abcdefghijklmnopqrst';

  it('builds both URLs from the approved ref, on https and the fixed pooler host', () => {
    expect(probeTarget(ref)).toEqual({
      supabaseUrl: `https://${ref}.supabase.co`,
      dbUrl: `postgresql://postgres.${ref}@${PROBE_DB_HOST}:6543/postgres`,
    });
  });

  it.each([
    undefined,
    '',
    'short',
    'ABCDEFGHIJKLMNOPQRST',
    'abcdefghijklmnopqrst.evil.example',
    'abcdefghijklmnopqrs/',
  ])('refuses a ref that is not a 20-character project ref: %s', bad => {
    expect(() => probeTarget(bad)).toThrow('20-character project ref');
  });
});

describe('probeRoles', () => {
  it('starts with an exhibitor and alternates', () => {
    expect(probeRoles({ sessions: 3, role: 'mixed' })).toEqual([
      'exhibitor',
      'secretary',
      'exhibitor',
    ]);
    expect(probeRoles({ sessions: 2, role: 'secretary' })).toEqual(['secretary', 'secretary']);
  });
});

describe('renderProbeEvidence', () => {
  const platform = {
    statementTotals: {
      statements: 1,
      calls: 10,
      totalExecTimeMs: 1_000,
      incomparableStatements: 0,
    },
    statementWindowMs: 30_000,
    statementDeltas: [
      { queryId: '1', calls: 10, rows: 0, totalExecTimeMs: 1_000, meanExecTimeMs: 100 },
    ],
  } as unknown as PlatformObservation;
  const phase = (failedRequests: number): ProbePhaseResult => ({
    label: 'First pass (cold hydration)',
    sessions: 2,
    passes: 2,
    requests: 20,
    failedRequests,
    apiErrorResponses: 0,
    rows: 500,
    windowMs: 20_000,
    platform,
  });
  const input = {
    generatedAt: '2026-12-18T00:00:00.000Z',
    workloadVersion: 'g9-readers-test',
    computeTier: 'Micro',
    config: {
      sizes: [2],
      idleControlMs: 30_000,
      steadyPasses: 3,
      passGapMs: 20_000,
      role: 'mixed' as const,
    },
  };

  it('is valid with no failed requests and shows cost per session', () => {
    const text = renderProbeEvidence({ ...input, phases: [phase(0)] });
    expect(text).toContain('- Result: valid');
    // The version comes from the run's record, and the report says armbands are unfiltered.
    expect(text).toContain('- Workload version: g9-readers-test');
    expect(text).toContain('NOT limited to an attended show');
    expect(text).toContain('Requests per pass: 10');
    expect(text).toContain('Database time per session: 500 ms');
    // The ladder summary: one row per phase with DB time per reader and per reader per pass.
    expect(text).toContain('| 2 | First pass (cold hydration) | 1000 | 500 | 500 | 20 | 30 |');
    expect(text).toContain('API readers only');
  });

  it('is invalid when any request failed', () => {
    const phases = [phase(0), phase(2)];
    expect(probeFailedRequests(phases)).toBe(2);
    expect(renderProbeEvidence({ ...input, phases })).toContain('INVALID: 2 failed request(s)');
  });

  it('is invalid, with the reason, when a phase has no statement totals', () => {
    const missing: ProbePhaseResult = {
      ...phase(0),
      platform: { statementDeltas: [] } as unknown as PlatformObservation,
    };
    expect(probeInvalidReasons([phase(0), missing])).toEqual([
      'no statement totals for "First pass (cold hydration)" (the pg_stat_statements read failed)',
    ]);
    expect(renderProbeEvidence({ ...input, phases: [missing] })).toContain(
      'INVALID: no statement totals'
    );
    expect(probeInvalidReasons([phase(0)])).toEqual([]);
  });

  it('is invalid when a retry recovered a failed response, or the counters were reset', () => {
    const recovered: ProbePhaseResult = { ...phase(0), apiErrorResponses: 3 };
    expect(probeInvalidReasons([recovered])).toEqual([
      '3 non-2xx response(s), including ones a retry recovered',
    ]);
    const reset: ProbePhaseResult = {
      ...phase(0),
      platform: {
        ...phase(0).platform,
        statementTotals: { statements: 1, calls: 1, totalExecTimeMs: 1, incomparableStatements: 2 },
      },
    };
    expect(probeInvalidReasons([reset])[0]).toContain('reset or evicted 2 statement(s)');
  });
});
