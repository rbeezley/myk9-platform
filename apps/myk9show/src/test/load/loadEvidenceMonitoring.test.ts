import { describe, expect, it } from 'vitest';
import { evaluateLoadResult } from './loadEvaluation';
import { buildLoadEvidence, renderLoadEvidenceMarkdown } from './loadEvidence';
import { passingG9Observation } from './loadG9Acceptance.fixtures';
import { pressureInterval, summarizePressureSeries } from './loadPlatformPressure';
import { G9_NORMAL_SCENARIO } from './loadScenario';
import { RequestTrafficTally } from './loadRequestTraffic';
import { renderLoadStepSummary } from './loadStepSummary';

function evidence(withMonitoring: boolean) {
  const base = passingG9Observation();
  const tally = new RequestTrafficTally();
  const device = tally.device();
  device.start('r1', 'https://abc.supabase.co/rest/v1/dogs?select=*', 'GET', 1_785_283_200_000);
  device.finish('r1', 1_785_283_200_100);
  const cpu = (user: number, iowait: number) =>
    new Map([
      ['user', user],
      ['iowait', iowait],
      ['idle', 1000],
    ]);
  const pressure = pressureInterval(
    { cpuSecondsByMode: cpu(10, 10) },
    { cpuSecondsByMode: cpu(20, 70) },
    1_785_283_260_000,
    60
  );
  const observation = {
    ...base,
    ...(withMonitoring ? { requestTraffic: tally.observation() } : {}),
    platform: {
      ...base.platform!,
      ...(withMonitoring
        ? {
            pressureSeries: [pressure],
            pressureSummary: summarizePressureSeries([pressure]),
            databaseActivity: { peakActive: 12, peakWaiting: 4 },
          }
        : {}),
    },
  };
  return buildLoadEvidence({
    target: { mode: 'e2e', projectRef: 'approved', computeTier: 'Micro', gateEligible: true },
    scenario: G9_NORMAL_SCENARIO,
    observation,
    evaluation: evaluateLoadResult(G9_NORMAL_SCENARIO, observation),
    generatedAt: '2026-12-18T00:00:00.000Z',
  });
}

describe('monitoring in the aggregate evidence (MYK9-3223, MYK9-3229)', () => {
  it('shows request traffic, database activity and disk wait apart from CPU work', () => {
    const markdown = renderLoadEvidenceMarkdown(evidence(true));
    expect(markdown).toContain('## Browser request traffic');
    expect(markdown).toContain('| rest/dogs | 1 | 100% |');
    expect(markdown).toContain('## Database activity');
    expect(markdown).toContain('blocked on a lock, I/O or buffer, peak');
    expect(markdown).toContain('): 4');
    expect(markdown).toContain('## Memory, swap, disk wait and disk');
    expect(markdown).toContain('disk-wait (iowait) peak');
    expect(markdown).toContain('## How sessions started');
  });

  it('the step summary carries the traffic and pressure rows', () => {
    const summary = renderLoadStepSummary(evidence(true));
    expect(summary).toContain(
      'first minute, median / p95 / max (budget target: under 60): 1 / 1 / 1'
    );
    expect(summary).toContain('Peak in-flight API requests');
    expect(summary.match(/Not measured here/g)).toHaveLength(1);
    expect(summary.match(/first minute/g)).toHaveLength(1);
    expect(summary).toContain('CPU executing / disk wait peak');
  });

  it('says missing, never zero, when a run recorded none of it', () => {
    const markdown = renderLoadEvidenceMarkdown(evidence(false));
    expect(markdown).toContain('Browser request traffic: missing');
    expect(markdown).toContain('Memory, swap and disk series: missing');
    expect(markdown).toContain('Statements running at once, peak (measured, 2 s probe): n/a');
    const summary = renderLoadStepSummary(evidence(false));
    expect(summary).toContain('missing |');
  });
});

it('keeps endpoints expanded in the artifact and collapsible in the summary', () => {
  const run = evidence(true);
  const summary = renderLoadStepSummary(run);
  expect(summary).toMatch(/<details>[\s\S]*\| rest\/dogs \| 1 \| 100% \|[\s\S]*<\/details>/);
  expect(renderLoadEvidenceMarkdown(run)).not.toContain('<details>');
});
