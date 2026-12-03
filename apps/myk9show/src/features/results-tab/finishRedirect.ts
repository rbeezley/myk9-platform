/**
 * MYK9-2693: Finish has no class list. A link that still names a class or a Finish line on the
 * Finish address goes where that work now lives: class work on Show Desk, initials on the
 * judge-day rows. One function so the page and its tests read the same rule.
 */
import { calculateResultsRowsLeft } from '@/features/show-closeout/fromResultsRows';
import { openClassListLine } from '@/features/show-closeout/finishList';
import type { WhatIsLeftTrial } from '@/features/show-closeout/whatIsLeft';
import {
  getShowDeskClassHref,
  getShowDeskClassSetHref,
  getShowHomeHref,
} from '@/features/show-map/cockpit/cockpitRoutes';
import type { ResultsClassRow } from './buildResultsClassRows';
import { getJudgeDaysHref, getResultsListHref } from './resultsTabRoutes';

/** The registry-wide initials keys older links carry (`akc-judge-initials`, `ukc-judge-signature`). */
const INITIALS_KEY = /-judge-(initials|signature)$/;

/**
 * Where a Finish URL should go instead, or `null` to stay. `rows` must be the confirmed read: a
 * class id is looked up there for its day.
 */
export function finishRedirect({
  showId,
  params,
  rows,
  trials,
}: {
  showId: string;
  params: URLSearchParams;
  rows: readonly ResultsClassRow[];
  trials: readonly WhatIsLeftTrial[];
}): string | null {
  const classId = params.get('classId')?.trim();
  if (classId) {
    const row = rows.find(candidate => candidate.id === classId);
    // Without its day the class is still named, so Show Desk reports it unavailable instead of
    // opening another class (MYK9-1996).
    return row?.trialDate
      ? getShowDeskClassHref({ showId, classId, day: row.trialDate })
      : getShowHomeHref({ showId, state: { statuses: [], focusedClassId: classId } });
  }
  const left = params.get('left')?.trim();
  if (!left) return null;
  if (INITIALS_KEY.test(left)) return getJudgeDaysHref(showId);
  const line = openClassListLine(showId, calculateResultsRowsLeft(rows, trials), left);
  if (!line) return getResultsListHref(showId);
  const dayOf = new Map(rows.map(row => [row.id, row.trialDate] as const));
  return getShowDeskClassSetHref({
    showId,
    classes: line.classIds.map(id => ({ id, day: dayOf.get(id) })),
  });
}
