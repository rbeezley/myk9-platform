import { useAuthContext } from '@/hooks/useAuthContext';
import { useRegistrationPermissions } from '@/hooks/useRegistrationPermissions';
import { hasClubSecretaryGrant } from '@/utils/roleScopes';
import { UserRole } from '@/types/auth-types';

/**
 * MYK9-2520 / MYK9-2632: who may RECORD money on this show. The same predicate as the
 * server's private.can_record_show_payment, which is public.is_show_operator: a site admin,
 * or a club-wide `secretary` of THIS show's club (not trial_secretary). A secretary of
 * another club who is a club admin here, a club admin with no secretary grant, and a
 * secretary pinned to one show (owner decision R3-b) are refused there. MYK9-2656: shared by
 * the payment step and the wizard's submit, which refuses a held paid-at-desk method with it.
 */
export function useCanRecordDeskPayment(clubId: string | undefined): boolean {
  const { isSecretary, isSiteAdmin } = useRegistrationPermissions();
  const { userWithRoles } = useAuthContext();
  // The literal secretary role only, club-wide, as the server (owner decision 2026-12-05).
  return (
    isSiteAdmin ||
    (isSecretary && hasClubSecretaryGrant(userWithRoles, clubId, [UserRole.SECRETARY]))
  );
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
