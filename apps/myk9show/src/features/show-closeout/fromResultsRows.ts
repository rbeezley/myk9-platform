import type { ResultsClassRow } from '@/features/results-tab/buildResultsClassRows';
import { pendingReviewLine } from './closeConcerns';
import {
  calculateWhatIsLeft,
  type WhatIsLeft,
  type WhatIsLeftClass,
  type WhatIsLeftInput,
  type WhatIsLeftTrial,
} from './whatIsLeft';

/** A Results tab row, as the calculation of what is left reads a class. */
export function resultsRowToLeftClass(
  row: ResultsClassRow,
  clearToPost?: ReadonlySet<string>
): WhatIsLeftClass {
  const held =
    (row.phase === 'needs-checking' && (!row.statusCompleted || row.resultsCanonical === null)) ||
    // Unsent changes on this device (`useClearToPostClassIds`); absent: the caller does not look.
    ((row.phase === 'needs-checking' || row.phase === 'ready-to-release') &&
      clearToPost !== undefined &&
      !clearToPost.has(row.id));
  return {
    id: row.id,
    trialId: row.trialId,
    // No stored status: the row's phase already says a class is cancelled.
    expectedCount: row.expectedCount,
    scoredCount: row.scoredCount,
    releasedAt: row.releasedAt,
    phase: row.phase,
    // Show Desk's own gates for checking and posting a scored class.
    ...(held ? { postBlocked: true as const } : {}),
    takesJudgeSignOff: row.takesJudgeSignOff,
    judgeSignedOffAt: row.judgeSignedOffAt,
  };
}

/**
 * What the Results tab's rows leave to do. The rows carry no incidents or submissions, so only
 * the class lines are answered here; the rest report unknown rather than nothing, unless the
 * caller passes the send records, score history or incident summary it has read. Pass the show's trials to
 * get each registry's own lines, and the shared flag read (`useCloseoutFlaggedPulls`, MYK9-2180)
 * for the unconfirmed pull flags; without it there is no such line.
 */
export function calculateResultsRowsLeft(
  rows: readonly ResultsClassRow[],
  trials: readonly WhatIsLeftTrial[] = [],
  sent: Pick<
    WhatIsLeftInput,
    | 'submissions'
    | 'scoreChanges'
    | 'handlerClashes'
    | 'flaggedPulls'
    | 'paymentDue'
    | 'deskPayments'
  > &
    Partial<Pick<WhatIsLeftInput, 'entries' | 'incidents'>> & {
      /** False = the entries read is stale or failed: the refund and review lines read unknown, whatever it holds. */
      entriesReadable?: boolean | undefined;
      /** The classes Show Desk would post right now; absent: unsent changes are not looked at. */
      clearToPost?: ReadonlySet<string> | undefined;
    } = {
    submissions: null,
  }
): WhatIsLeft {
  const left = calculateWhatIsLeft({
    classes: rows.map(row => resultsRowToLeftClass(row, sent.clearToPost)),
    trials,
    entries: sent.entries ?? [],
    incidents: sent.incidents ?? null,
    submissions: sent.submissions,
    scoreChanges: sent.scoreChanges,
    handlerClashes: sent.handlerClashes,
    flaggedPulls: sent.flaggedPulls,
    paymentDue: sent.paymentDue,
    deskPayments: sent.deskPayments,
  });
  if (sent.entriesReadable !== false) return left;
  return {
    ...left,
    lines: left.lines.map(line =>
      line.kind === 'pending-review'
        ? pendingReviewLine(null)
        : line.kind === 'refund-review'
          ? {
              ...line,
              label: 'Refunds to decide: the entries could not be refreshed',
              count: null,
              open: null,
            }
          : line
    ),
  };
}
