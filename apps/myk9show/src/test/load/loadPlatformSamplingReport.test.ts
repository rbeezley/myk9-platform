import { describe, expect, it } from 'vitest';
import type { PlatformObservation } from './loadEvaluation';
import { describePeakConnections, describeSamplingMisses } from './loadPlatformSamplingReport';

function platform(overrides: Partial<PlatformObservation>): PlatformObservation {
  return {
    peakCpuPercent: 99,
    peakIoPercent: 100,
    peakConnections: 33,
    connectionCap: 60,
    statementDeltas: [],
    ...overrides,
  } as PlatformObservation;
}

describe('platform sampling report lines (MYK9-3258)', () => {
  it('prints a withheld connection peak as unavailable with counts, never NaN', () => {
    // The Dec 19 Micro run printed "NaN / 60".
    const text = describePeakConnections(
      platform({
        peakConnections: Number.NaN,
        observedPeakConnections: 33,
        connectionSampling: { attempts: 376, succeeded: 245 },
      })
    );
    expect(text).toBe('unavailable (245 of 376 probes answered; observed at least 33)');
    expect(text).not.toContain('NaN');
  });

  it('prints a measured peak as the number', () => {
    expect(describePeakConnections(platform({}))).toBe('33');
  });

  it('lists missed samples by kind for both streams, with the longest gap', () => {
    expect(
      describeSamplingMisses(
        platform({
          resourceSampling: {
            attempts: 13,
            succeeded: 6,
            failures: [
              { kind: 'timeout', count: 4 },
              { kind: 'http', status: 504, count: 1 },
            ],
          },
          connectionSampling: {
            attempts: 376,
            succeeded: 345,
            failures: [
              { kind: 'busy', count: 28 },
              { kind: 'timeout', count: 3 },
            ],
            longestGapMs: 31_500,
          },
        })
      )
    ).toBe('timeout ×4, http 504 ×1 / busy ×28, timeout ×3; longest gap 31.5 s');
  });

  it('says when an older artifact did not record why probes were missed', () => {
    expect(
      describeSamplingMisses(
        platform({
          resourceSampling: { attempts: 2, succeeded: 2, failures: [] },
          connectionSampling: { attempts: 376, succeeded: 245 },
        })
      )
    ).toBe('none / 131 (kinds not recorded)');
  });
});
