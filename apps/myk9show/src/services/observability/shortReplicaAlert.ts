import * as Sentry from '@sentry/react';
import { setShortReplicaReporter, type ShortReplicaObservation } from '@myk9/replication';
import { attemptReport, newIncidentReport, type IncidentReport } from './incidentReports';
import { reportShowDayProblem, showIdOfReplicaScope } from './showDayProblem';

/**
 * One Sentry event per table and scope while a download stays short of the
 * server's count (MYK9-2254). The sync engine is logger-free and calls ONE
 * reporter, registered once at startup, after every counted full sync, whoever
 * ran it. The sync runs every minute and a short device stays short, so a
 * (table, scope) is remembered until THAT table and scope completes whole,
 * which re-arms only it. In memory: a reload reports once more, which is the
 * safe direction.
 *
 * No banner and no toast: the offline line and the checklist already say an
 * offline copy is incomplete (docs/INTENT.md, "Offline Is Normal, Not Broken").
 */
const reported = new Set<string>();
/**
 * MYK9-2402: the operator's phone is told once the server has taken the incident, and the sync
 * that runs every minute is the retry clock (incidentReports.ts: 5, 15, 30 minutes after a
 * refusal or error). Re-armed with the Sentry key when the scope completes whole.
 */
const operatorReports = new Map<string, IncidentReport>();

const keyOf = (tableName: string, scope: string | undefined) =>
  JSON.stringify([tableName, scope ?? '']);

export function reportShortReplica({ tableName, scope, short }: ShortReplicaObservation): void {
  const key = keyOf(tableName, scope);
  if (!short) {
    reported.delete(key);
    operatorReports.delete(key);
    return;
  }
  reportToOperator(key, tableName, scope);
  if (reported.has(key)) return;
  reported.add(key);
  Sentry.withScope(sentryScope => {
    sentryScope.setLevel('error');
    sentryScope.setTag('replication_table', short.tableName);
    sentryScope.setTag('replication_scope', short.scope ?? 'none');
    sentryScope.setFingerprint(['short-replica', short.tableName, short.scope ?? '']);
    sentryScope.setContext('short_replica', {
      table: short.tableName,
      scope: short.scope ?? null,
      serverCount: short.serverCount,
      deviceCount: short.deviceCount,
    });
    Sentry.captureMessage(
      `Offline copy is short: ${short.tableName} holds ${short.deviceCount} of ${short.serverCount} rows`
    );
  });
}

/** A show id only when the scope is one; an unscoped download is a platform-level report. */
function reportToOperator(key: string, tableName: string, scope: string | undefined): void {
  let report = operatorReports.get(key);
  if (!report) {
    report = newIncidentReport();
    operatorReports.set(key, report);
  }
  void attemptReport(report, () =>
    reportShowDayProblem('short_download', showIdOfReplicaScope(tableName, scope))
  );
}

/** Called once where observability starts. */
export function registerShortReplicaReporter(): void {
  setShortReplicaReporter(reportShortReplica);
}

export function resetShortReplicaReportsForTests(): void {
  reported.clear();
  operatorReports.clear();
}
