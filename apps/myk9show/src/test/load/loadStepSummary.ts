import { renderDatabaseActivity } from './loadPlatformDatabase';
import { describeWriteSeries } from './loadWriteSeries';
import { renderSessionStarts, describeWorkloadVersion, type LoadRunEvidence } from './loadEvidence';
import { describeCadenceMix } from './loadVirtualUserCadenceMix';
import { formatApiErrorCounts } from './loadErrorCodes';
import { pressureSummaryRow } from './loadPlatformPressure';
import { renderRequestTraffic, requestTrafficSummaryRows } from './loadRequestTraffic';
import { summarizeResourceSeries } from './loadPlatformResources';
import { MIN_PLATFORM_COVERAGE_PERCENT, verdictLabel, coveragePercent } from './loadVerdict';

function percent(value: number | undefined): string {
  return value === undefined ? 'missing' : `${value.toFixed(1)}%`;
}

/**
 * The GitHub step summary: what an operator reads before opening any artifact.
 * Leads with the verdict, and for NO VERDICT says why in the first lines, so a
 * run that could not be judged is never skimmed as a pass or a threshold fail.
 */
export function renderLoadStepSummary(evidence: LoadRunEvidence): string {
  const { evaluation, observation, scenario } = evidence;
  const platform = observation.platform;
  const resources = platform?.resourceSummary ?? summarizeResourceSeries(platform?.resourceSeries);
  const lines = [
    `## G9 load rehearsal: ${verdictLabel(evaluation.verdict)}`,
    '',
    `- Size: ${scenario.configuredSessions} sessions (${scenario.configuredRingsideSessions} ringside)${evaluation.informational ? ', reduced size, cannot claim the G9 gate' : ''}`,
  ];
  if (evaluation.verdict === 'no-verdict') {
    lines.push(
      '',
      `**NO VERDICT.** Telemetry covered too little of the window to judge (${MIN_PLATFORM_COVERAGE_PERCENT}% required). This is neither a pass nor a threshold failure; re-run once the project is healthy.`,
      ...evaluation.noVerdictReasons.map(reason => `- ${reason}`)
    );
  }
  if (evaluation.verdict === 'not-comparable') {
    lines.push(
      '',
      '**NOT COMPARABLE.** This run is not the 2026-11-17 G9 contract workload, so it cannot pass G9 or establish a ceiling. No threshold failed; the measures below are diagnostics.',
      ...evaluation.notComparableReasons.map(reason => `- ${reason}`)
    );
  }
  lines.push(
    '',
    '| Measure | Value |',
    '| --- | --- |',
    `| Resource sampling coverage | ${percent(platform?.resourceCoveragePercent ?? coveragePercent(platform?.resourceSampling))} |`,
    `| Connection sampling coverage | ${percent(platform?.connectionCoveragePercent ?? coveragePercent(platform?.connectionSampling))} |`,
    `| Workload version | ${describeWorkloadVersion(evidence.workloadVersion)} |`,
    `| API reader cadence mix | ${describeCadenceMix(observation.virtualUserCadenceMix)} |`,
    `| Requests / failed | ${observation.requestCount} / ${observation.failedRequestCount} |`,
    `| Error rate | ${observation.errorRate} |`,
    `| Throughput | ${observation.throughputRps} req/s |`,
    `| API p95 / scoring p95 | ${observation.apiP95Ms} / ${observation.scoringWriteP95Ms} ms |`,
    `| Method-aware series (no preflights or 304s) | ${describeWriteSeries(observation.writeSeries)} |`,
    `| Supabase CPU mean / p95 / peak | ${resources ? `${resources.cpuMeanPercent} / ${resources.cpuP95Percent} / ${resources.cpuPeakPercent}%` : 'missing'} |`,
    `| Supabase IO mean / p95 / peak | ${resources ? `${resources.ioMeanPercent} / ${resources.ioP95Percent} / ${resources.ioPeakPercent}%` : 'missing'} |`,
    `| Peak connections / cap | ${platform?.peakConnections ?? 'missing'} / ${platform?.connectionCap ?? 'missing'} |`,
    `| API errors by code | ${formatApiErrorCounts(observation.apiErrorCounts)} |`,
    pressureSummaryRow(platform?.pressureSummary),
    ...requestTrafficSummaryRows(observation.requestTraffic)
  );
  if (evaluation.failures.length > 0) {
    lines.push('', '### Failures', ...evaluation.failures.map(failure => `- ${failure}`));
  }
  lines.push(
    '',
    '### How sessions started',
    '',
    renderSessionStarts(evidence),
    '',
    '### Browser request traffic',
    '',
    renderRequestTraffic(observation.requestTraffic),
    '',
    '### Database activity',
    '',
    renderDatabaseActivity(platform?.databaseActivity)
  );
  return `${lines.join('\n')}\n`;
}
