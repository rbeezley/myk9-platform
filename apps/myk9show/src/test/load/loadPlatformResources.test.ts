import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { evaluateLoadResult } from './loadEvaluation';
import { buildLoadEvidence, renderLoadEvidenceMarkdown } from './loadEvidence';
import { passingG9Observation } from './loadG9Acceptance.fixtures';
import { readUsablePlatformArtifact } from './loadPlatformArtifact';
import {
  renderResourceEvidence,
  summarizeResourceSeries,
  type PlatformResourceSample,
} from './loadPlatformResources';
import { G9_NORMAL_SCENARIO } from './loadScenario';
import { renderLoadStepSummary } from './loadStepSummary';

const START = 1_785_283_200_000;

function series(cpu: readonly number[], io: readonly number[]): PlatformResourceSample[] {
  return cpu.map((cpuPercent, index) => ({
    atMs: START + (index + 1) * 60_000,
    intervalSeconds: 60,
    cpuPercent,
    ioPercent: io[index],
  }));
}

describe('Supabase CPU/IO summary', () => {
  it('reports mean, nearest-rank p95, peak and time spent saturated', () => {
    const summary = summarizeResourceSeries(
      series([10, 20, 30, 40, 50, 60, 70, 80, 90, 100], [1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
    );
    expect(summary).toEqual({
      samples: 10,
      cpuMeanPercent: 55,
      cpuP95Percent: 100,
      cpuPeakPercent: 100,
      ioMeanPercent: 5.5,
      ioP95Percent: 10,
      ioPeakPercent: 10,
      cpuSaturatedSamples: 2,
    });
  });

  it('ignores samples that could not be computed (NaN, or null after JSON)', () => {
    const roundTripped = JSON.parse(
      JSON.stringify(series([Number.NaN, 40], [Number.NaN, 5]))
    ) as PlatformResourceSample[];
    expect(summarizeResourceSeries(roundTripped)).toMatchObject({
      samples: 1,
      cpuPeakPercent: 40,
    });
  });

  it('is undefined, not zero, when no sample landed', () => {
    expect(summarizeResourceSeries([])).toBeUndefined();
    expect(summarizeResourceSeries(undefined)).toBeUndefined();
    expect(renderResourceEvidence(undefined)).toMatch(/missing/);
  });

  it('renders each sample as an offset into the load window', () => {
    const rendered = renderResourceEvidence(series([95, 30], [50, 10]), START);
    expect(rendered).toContain('| +60 s | 60 s | 95% | 50% |');
    expect(rendered).toContain('| +120 s | 60 s | 30% | 10% |');
    expect(rendered).toMatch(/1 of 2 samples at or above 90%/);
  });

  it('renders an uncomputable sample as n/a, never 0%, after the JSON round trip', () => {
    const roundTripped = JSON.parse(
      JSON.stringify(series([40, Number.NaN], [5, Number.NaN]))
    ) as PlatformResourceSample[];
    const rendered = renderResourceEvidence(roundTripped, START);
    expect(rendered).toContain('| +120 s | 60 s | n/a | n/a |');
    expect(rendered).not.toContain('| 0% |');
    expect(renderResourceEvidence(series([40, Number.NaN], [5, 7]), START)).toContain(
      '| +120 s | 60 s | n/a | 7% |'
    );
  });
});

describe('CPU/IO in the aggregate evidence', () => {
  const resourceSeries = series([35, 81.4, 60], [12, 46, 20]);

  function evidenceWith(platformSeries?: PlatformResourceSample[]) {
    const base = passingG9Observation();
    const observation = {
      ...base,
      platform: {
        ...base.platform!,
        ...(platformSeries
          ? {
              resourceSeries: platformSeries,
              resourceSummary: summarizeResourceSeries(platformSeries),
            }
          : {}),
      },
    };
    return buildLoadEvidence({
      target: { mode: 'e2e', projectRef: 'approved', computeTier: 'Micro', gateEligible: true },
      scenario: G9_NORMAL_SCENARIO,
      observation,
      evaluation: evaluateLoadResult(G9_NORMAL_SCENARIO, observation),
      generatedAt: '2026-12-03T00:00:00.000Z',
    });
  }

  it('the evidence report carries the CPU/IO series and summary', () => {
    const markdown = renderLoadEvidenceMarkdown(evidenceWith(resourceSeries));
    expect(markdown).toContain('## Supabase CPU and IO');
    expect(markdown).toContain('Supabase CPU mean / p95 / peak: 58.8 / 81.4 / 81.4%');
    expect(markdown).toContain('Supabase IO mean / p95 / peak: 26 / 46 / 46%');
  });

  it('the step summary shows CPU/IO next to connections and the latency targets', () => {
    const summary = renderLoadStepSummary(evidenceWith(resourceSeries));
    expect(summary).toContain('| Supabase CPU mean / p95 / peak | 58.8 / 81.4 / 81.4% |');
    expect(summary).toContain('| Supabase IO mean / p95 / peak | 26 / 46 / 46% |');
    expect(summary).toContain('| Peak connections / cap | 30 / 60 |');
    expect(summary).toContain('| Throughput | 60 req/s |');
  });

  it('says missing rather than inventing a value when no series exists', () => {
    expect(renderLoadEvidenceMarkdown(evidenceWith())).toContain('Supabase CPU/IO series: missing');
    expect(renderLoadStepSummary(evidenceWith())).toContain(
      '| Supabase CPU mean / p95 / peak | missing |'
    );
  });

  it('the series survives the platform artifact the aggregate job reads', () => {
    const directory = mkdtempSync(resolve(tmpdir(), 'g9-platform-'));
    const run = { runId: '12345-1', startAtMs: START };
    const path = resolve(directory, 'platform.json');
    writeFileSync(
      path,
      JSON.stringify({
        schemaVersion: 1,
        ...run,
        platform: { ...passingG9Observation().platform!, resourceSeries },
      })
    );
    expect(readUsablePlatformArtifact(path, run)?.platform.resourceSeries).toEqual(resourceSeries);

    writeFileSync(
      path,
      JSON.stringify({
        schemaVersion: 1,
        ...run,
        platform: { ...passingG9Observation().platform!, resourceSeries: 'not a series' },
      })
    );
    expect(readUsablePlatformArtifact(path, run)).toBeUndefined();

    for (const broken of [[null], [{ cpuPercent: 1, ioPercent: 1 }]]) {
      writeFileSync(
        path,
        JSON.stringify({
          schemaVersion: 1,
          ...run,
          platform: { ...passingG9Observation().platform!, resourceSeries: broken },
        })
      );
      expect(readUsablePlatformArtifact(path, run)).toBeUndefined();
    }
  });
});
