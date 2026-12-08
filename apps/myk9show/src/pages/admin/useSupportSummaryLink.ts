/**
 * MYK9-2400: `?userId=<id>&panel=summary` is the Support Inbox's one-tap link to a person's
 * Support summary (the Support tab of the person panel). Without `panel=summary`, `?userId=`
 * still opens the role dialog, as it always has.
 */
import { useCallback } from 'react';
import type { SetURLSearchParams } from 'react-router-dom';
import type { User } from '@/types/user-types';

export function useSupportSummaryLink(
  searchParams: URLSearchParams,
  setSearchParams: SetURLSearchParams,
  deepLinkUser: User | null,
  roleAssignTarget: User | null
) {
  const isSummaryLink = searchParams.get('panel') === 'summary';
  // A row the admin picked for roles wins over the link.
  const summaryTarget = isSummaryLink && !roleAssignTarget ? deepLinkUser : null;

  /** Strips the link from the URL so a refetch or re-render cannot reopen the panel. */
  const clearSummaryLink = useCallback(() => {
    if (!searchParams.has('panel')) return;
    setSearchParams(
      prev => {
        const next = new URLSearchParams(prev);
        next.delete('userId');
        next.delete('panel');
        return next;
      },
      { replace: true }
    );
  }, [searchParams, setSearchParams]);

  return { isSummaryLink, summaryTarget, clearSummaryLink };
}

/** What the person panel needs for its Support tab; `open` starts it on that tab. */
export function supportSummaryFor(user: User, open: boolean) {
  return { authUserId: user.user_id ?? null, email: user.email ?? null, open };
}
