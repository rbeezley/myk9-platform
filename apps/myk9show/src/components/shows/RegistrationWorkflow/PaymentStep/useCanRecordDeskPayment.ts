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
