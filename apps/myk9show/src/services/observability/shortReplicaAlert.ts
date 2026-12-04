import * as Sentry from '@sentry/react';
import { setShortReplicaReporter, type ShortReplicaObservation } from '@myk9/replication';
import { reportShowDayProblem, showIdOfReplicaScope } from './showDayProblem';

/**
 * One Sentry event per table and scope while a download stays short of the
 * server's count (MYK9-2254). The sync engine is logger-free and calls ONE
 * reporter, registered once at startup, after every counted full sync, whoever
 * ran it. The sync runs every minute and a short device stays short, so a
 * (table, scope) is remembered until THAT table and scope completes whole,
 * which re-arms only it. In memory: a reload reports once more, which is the
 * safe direction. The operator's phone is told with the same once-per-incident
 * key (MYK9-2402), tracked apart from Sentry: a pass while signed out sends the
 * phone nothing, so the incident is reported on the first signed-in pass, and
 * that attempt is the one report, with no retry. The server pages once per
 * kind, show and show-local day, so a repeat after a re-arm the same day pages
 * nobody.
 *
 * No banner and no toast: the offline line and the checklist already say an
 * offline copy is incomplete (docs/INTENT.md, "Offline Is Normal, Not Broken").
 */
const reported = new Set<string>();
/**
 * Incidents the phone report was attempted for while signed in, or is in flight for. The value
 * is that attempt's own token, so a late "signed out" answer re-arms only its own attempt.
 */
const phoneReported = new Map<string, symbol>();

const keyOf = (tableName: string, scope: string | undefined) =>
  JSON.stringify([tableName, scope ?? '']);

export function reportShortReplica({ tableName, scope, short }: ShortReplicaObservation): void {
  const key = keyOf(tableName, scope);
  if (!short) {
    reported.delete(key);
    phoneReported.delete(key);
    return;
  }
  if (!phoneReported.has(key)) {
    // Held while the report is in flight so a quick second pass does not send it twice.
    const attempt = Symbol(key);
    phoneReported.set(key, attempt);
    // A show id only when the scope is one; an unscoped download is a platform-level report.
    void reportShowDayProblem('short_download', showIdOfReplicaScope(tableName, scope)).then(
      attempted => {
        if (!attempted && phoneReported.get(key) === attempt) phoneReported.delete(key);
      }
    );
  }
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

/** Called once where observability starts. */
export function registerShortReplicaReporter(): void {
  setShortReplicaReporter(reportShortReplica);
}

export function resetShortReplicaReportsForTests(): void {
  reported.clear();
  phoneReported.clear();
}
