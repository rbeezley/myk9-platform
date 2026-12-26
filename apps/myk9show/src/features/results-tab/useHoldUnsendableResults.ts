/**
 * "Send results" is recommended only when the submission page would accept the file (MYK9-3595).
 * The answer is that page's own reads (practice club, file preflight), made only while the send
 * would be the next step. Until they are read, and while either refuses, the line stays listed but
 * is never promoted.
 */
import { useMemo } from 'react';

import { useAKCSubmissionData } from '@/hooks/queries/useAKCSubmissionData';
import { useIsOnline } from '@/hooks/useNetworkStatus';
import { isQueryCurrent } from '@/lib/queryIsCurrent';
import { checkAKCSubmission } from '@/pages/secretary/ResultsSubmissionPage/akcPreflight';
import { TEST_CLUB_NOT_SENT_MESSAGE } from '@/pages/secretary/ResultsSubmissionPage/testClubRefusal';
import { useShowClubIsTest } from '@/pages/secretary/ResultsSubmissionPage/useShowClubIsTest';
import type { FinishListItem } from '@/features/show-closeout/finishList';

/** The one results file myK9 sends itself (`closeoutDuties`), so the one with a preflight. */
const AKC_FILE_KEY = 'akc-results-file';

export const RESULTS_FILE_REFUSED_NOTE =
  'The results file cannot be sent yet. Open this to see why.';

export function useHoldUnsendableResults(
  showId: string,
  items: readonly FinishListItem[],
  next: FinishListItem | undefined
): readonly FinishListItem[] {
  const asking = next?.key === AKC_FILE_KEY;
  const query = useAKCSubmissionData(asking ? showId : '');
  const online = useIsOnline();
  const data = asking && isQueryCurrent(query, online) ? query.data : undefined;
  const refused = useMemo(
    () => (data ? checkAKCSubmission(data).blockedMessage !== null : undefined),
    [data]
  );
  const club = useShowClubIsTest(asking ? showId : undefined);
  const testClub = asking && club.isTestClub;
  // Promoted only on two positive answers. A failed club read leaves the submission page offering
  // Send, for the server to decide; Finish does not recommend it.
  const ready = refused === false && club.isOrdinaryClub;
  return useMemo(() => {
    if (!asking || ready) return items;
    const note = testClub
      ? TEST_CLUB_NOT_SENT_MESSAGE
      : refused
        ? RESULTS_FILE_REFUSED_NOTE
        : undefined;
    return items.map(item =>
      item.key === AKC_FILE_KEY
        ? { ...item, notYet: true as const, ...(note ? { note } : {}) }
        : item
    );
  }, [asking, items, ready, refused, testClub]);
}
