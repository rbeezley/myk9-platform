import type { UnsentScore, UnsentWork } from '@/services/replication/unsentWork';
import {
  reportRefusedScore,
  type RefusedScoreReport,
} from '@/services/observability/refusedScoreReport';
import { unsentScoreReason } from './unsentScoreReason';

/**
 * MYK9-2017: which refused scores this device tells the secretary about, and when.
 *
 * Only a score whose newest version is refused (`state === 'refused'`): a waiting one may still
 * send, and a superseded one is not the dog's score any more. Only one this session saved
 * (`mine`, its own dead letters): a score saved under an earlier sign-in on this phone is not
 * this caller's to report, and the server could not name the right judge for it.
 *
 * Each refused version is reported once per app session. A report that reached the server, or
 * that the server will never take, is not sent again; one that did not reach it (no signal, a
 * hiccup) is released and tried at the next read of the queue. The server keeps one row per
 * change, so a repeat after a reload is harmless.
 */
const reported = new Map<string, 'sending' | 'done'>();

export function refusedScoreReport(score: UnsentScore): RefusedScoreReport | null {
  const fields = score.mutation.rpc?.fields;
  if (score.state !== 'refused' || !fields) return null;
  return {
    mutationId: score.mutation.id,
    entryId: score.entryId,
    fields,
    reason: unsentScoreReason(score),
    failureKind: score.mutation.failureKind,
  };
}

/** The refused scores of this session that are not reported yet. */
export function scoresToReport(work: UnsentWork, mine: ReadonlySet<string>): RefusedScoreReport[] {
  return work.scores.flatMap(score => {
    const report = refusedScoreReport(score);
    if (!report || !mine.has(report.mutationId) || reported.has(report.mutationId)) return [];
    return [report];
  });
}

/** Send each report once; released for a later try when it did not reach the server. */
export function sendRefusedScoreReports(reports: readonly RefusedScoreReport[]): void {
  for (const report of reports) {
    if (reported.has(report.mutationId)) continue;
    reported.set(report.mutationId, 'sending');
    void reportRefusedScore(report).then(outcome => {
      if (outcome === 'done') reported.set(report.mutationId, 'done');
      else reported.delete(report.mutationId);
    });
  }
}

export function hasRefusedScore(work: UnsentWork): boolean {
  return work.scores.some(score => score.state === 'refused');
}

export function resetRefusedScoreReportsForTests(): void {
  reported.clear();
}
