/**
 * "Send results" is recommended only when the submission page would accept the file (MYK9-3595).
 * The answer is that page's own read and preflight, made only while the send would be the next
 * step. Until it is read, and while it refuses, the line stays listed but is never promoted.
 */
import { useMemo } from 'react';

import { useAKCSubmissionData } from '@/hooks/queries/useAKCSubmissionData';
import { useIsOnline } from '@/hooks/useNetworkStatus';
import { isQueryCurrent } from '@/lib/queryIsCurrent';
import { checkAKCSubmission } from '@/pages/secretary/ResultsSubmissionPage/akcPreflight';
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
  return useMemo(() => {
    if (!asking || refused === false) return items;
    return items.map(item =>
      item.key === AKC_FILE_KEY
        ? {
            ...item,
            notYet: true as const,
            ...(refused ? { note: RESULTS_FILE_REFUSED_NOTE } : {}),
          }
        : item
    );
  }, [asking, items, refused]);
}
