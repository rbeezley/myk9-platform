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
export function resultsRowToLeftClass(row: ResultsClassRow): WhatIsLeftClass {
  return {
    id: row.id,
    trialId: row.trialId,
    // No stored status: the row's phase already says a class is cancelled.
    expectedCount: row.expectedCount,
    scoredCount: row.scoredCount,
    ...resultsRowReleaseFacts(row),
  };
}

/**
 * The release facts a row knows (MYK9-2810), shared by the Finish list and the close step so the
 * two read a row the same way. A class with no release record has `phase === 'release-unknown'`
 * (its `releasedAt` is null only because nothing was read): it carries no release fact, so it is
 * neither unposted nor posted. With the print history unreadable, a printed sheet looks unprinted:
 * only the posting stamp is passed, never the print or sign-off phase.
 */
export function resultsRowReleaseFacts(
  row: ResultsClassRow
): Pick<WhatIsLeftClass, 'releasedAt' | 'phase' | 'takesJudgeSignOff' | 'judgeSignedOffAt'> {
  if (row.phase === 'release-unknown') return {};
  if (row.paperworkAvailable === false) return { releasedAt: row.releasedAt };
  return {
    releasedAt: row.releasedAt,
    phase: row.phase,
    takesJudgeSignOff: row.takesJudgeSignOff,
    judgeSignedOffAt: row.judgeSignedOffAt,
  };
}

/**
 * What the Results tab's rows leave to do. The tab carries no incidents or submissions, so only
 * the class lines are answered here; the rest report unknown rather than nothing, unless the
 * caller passes the send records (and the score history) it has read. Pass the show's trials to
 * get each registry's own lines, and the shared flag read (`useCloseoutFlaggedPulls`, MYK9-2180)
 * for the unconfirmed pull flags; without it there is no such line.
 */
export function calculateResultsRowsLeft(
  rows: readonly ResultsClassRow[],
  trials: readonly WhatIsLeftTrial[] = [],
  sent: Pick<
    WhatIsLeftInput,
    'submissions' | 'scoreChanges' | 'handlerClashes' | 'flaggedPulls' | 'paymentDue'
  > &
    Partial<Pick<WhatIsLeftInput, 'entries'>> & {
      /** False = the entries read is stale or failed: the refund and review lines read unknown, whatever it holds. */
      entriesReadable?: boolean | undefined;
    } = {
    submissions: null,
  }
): WhatIsLeft {
  const left = calculateWhatIsLeft({
    classes: rows.map(resultsRowToLeftClass),
    trials,
    entries: sent.entries ?? [],
    incidents: null,
    submissions: sent.submissions,
    scoreChanges: sent.scoreChanges,
    handlerClashes: sent.handlerClashes,
    flaggedPulls: sent.flaggedPulls,
    paymentDue: sent.paymentDue,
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
