/**
 * Who Ringside lets in to one show, by standing or by an entry today. The one rule, read by
 * `AtShowAccessGate` and by the show page's Ringside button, so the page never offers a door the
 * gate then shuts (MYK9-3463).
 */
import { useAuthContext } from '@/hooks/useAuthContext';
import { useEntriesPersonId } from '@/hooks/useEntriesPersonId';
import { useAccountTodayAutoFavorites } from '@/features/show-today/accountTodayEntries';
import { useLocalEntryForShowToday } from './useLocalEntryForShowToday';
import { useRehydrateRingsideGrant } from './useRehydrateRingsideGrant';
import { hasRingsideStaffRole } from './ringsideAccountAccess';

export function useRingsideAdmission(showId: string | undefined) {
  const { user, hasRole } = useAuthContext();
  const grantRole = useRehydrateRingsideGrant(showId);
  const hasAccountStaffRole = hasRingsideStaffRole(hasRole);
  const needsAccountEntry = Boolean(user && !grantRole && !hasAccountStaffRole);
  const accountToday = useAccountTodayAutoFavorites(needsAccountEntry ? showId : undefined);
  // MYK9-1346: an exhibitor who already holds an entry for this show in the
  // replica is admitted while the server confirms in the background, so first
  // paint does not wait on a saturated server. Same audience as the RPC above.
  const personId = useEntriesPersonId();
  const { hasLocalEntryToday } = useLocalEntryForShowToday(
    needsAccountEntry ? personId : null,
    showId
  );
  // The server has said no only once it has ANSWERED (sticky: `data` is kept
  // through later refetches and errors) and the answer holds no entry for today.
  // Until then the replica entry admits: while the RPC is loading; while it is
  // PAUSED because the device is offline (React Query's `networkMode: 'online'`
  // leaves it without data); after it ERRORS (timeout, offline); and during a
  // REFETCH after a failed fetch, which resets `error` to null and `status` to
  // 'pending' while `isFetched` stays true, so neither `isFetched`, `isSuccess`
  // nor `error === null` can stand in for "answered". A settled "no" stays
  // closed through a later failed refetch. The replica entry is positive
  // evidence and RLS still guards every read and write.
  const serverSaidNo = accountToday.hasServerAnswer && !accountToday.hasAccountEntryForShow;
  const admittedLocally = needsAccountEntry && hasLocalEntryToday && !serverSaidNo;

  return {
    grantRole,
    hasAccountStaffRole,
    accountToday,
    admittedLocally,
    admitted: Boolean(
      grantRole || hasAccountStaffRole || accountToday.hasAccountEntryForShow || admittedLocally
    ),
  };
}
