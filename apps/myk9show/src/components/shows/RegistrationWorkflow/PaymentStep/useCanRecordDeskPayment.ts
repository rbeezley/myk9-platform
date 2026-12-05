import { useAuthContext } from '@/hooks/useAuthContext';
import { useRegistrationPermissions } from '@/hooks/useRegistrationPermissions';
import { hasClubSecretaryGrant } from '@/utils/roleScopes';

/**
 * MYK9-2520 / MYK9-2632: who may RECORD money on this show. The same predicate as the
 * server's private.can_record_show_payment, which is public.is_show_operator: a site admin,
 * or a club-wide secretary of THIS show's club (is_trial_secretary(club)). A secretary of
 * another club who is a club admin here, a club admin with no secretary grant, and a
 * secretary pinned to one show (owner decision R3-b) are refused there. MYK9-2656: shared by
 * the payment step and the wizard's submit, which refuses a held paid-at-desk method with it.
 */
export function useCanRecordDeskPayment(clubId: string | undefined): boolean {
  const { isSiteAdmin } = useRegistrationPermissions();
  const { userWithRoles } = useAuthContext();
  // The club-scoped grant IS the secretary test, as on the server: it also admits a club-wide
  // trial_secretary, whom the global isSecretary (the literal secretary role) leaves out.
  return isSiteAdmin || hasClubSecretaryGrant(userWithRoles, clubId);
}

/**
 * MYK9-2656: the same answer for a submit guard, where an unresolved identity is its own state.
 * `undefined` while the show's club or the caller's roles are not known yet (a cold offline
 * boot), and the submit then refuses a fee-bearing desk payment in plain words until it is
 * known (fails closed, owner 2026-12-01); a boolean only once both are known.
 */
export function useDeskPaymentRecordRight(clubId: string | undefined): boolean | undefined {
  const { userWithRoles } = useAuthContext();
  const canRecord = useCanRecordDeskPayment(clubId);
  if (!clubId || !userWithRoles) return undefined;
  return canRecord;
}
