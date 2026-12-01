import { useAuthContext } from '@/hooks/useAuthContext';
import { useRegistrationPermissions } from '@/hooks/useRegistrationPermissions';
import { useCanUseDeskPaymentActions } from './useCanUseDeskPaymentActions';

/**
 * MYK9-2520: who may RECORD money on this show. The same predicate as the server's
 * private.can_record_show_payment: a site admin, or an official of THIS show
 * (is_show_office_manager, which canUseDeskPaymentActions mirrors) who holds the
 * secretary role anywhere (has_role('secretary') takes no club). A club admin without
 * the secretary role is refused there. MYK9-2656: shared by the payment step and the
 * wizard's submit, which refuses a held paid-at-desk method with it.
 */
export function useCanRecordDeskPayment(clubId: string | undefined): boolean {
  const { isSecretary, isSiteAdmin } = useRegistrationPermissions();
  const canUseDeskPaymentActions = useCanUseDeskPaymentActions(clubId);
  return isSiteAdmin || (isSecretary && canUseDeskPaymentActions);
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
