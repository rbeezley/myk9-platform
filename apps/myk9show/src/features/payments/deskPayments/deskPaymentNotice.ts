/**
 * MYK9-2479: a saved desk payment that stopped is never offered in the general "couldn't save"
 * notice, whose Discard would drop money the ledger may hold. Its entry form shows it, with Try
 * again, and Remove only after the ledger says it was not recorded.
 */
import { toast } from 'sonner';
import type { SyncFailedEventDetail } from '@/providers/replicationSyncFormatters';
import { isDeskPaymentMutation } from './deskPaymentIds';

export const DESK_PAYMENT_STOPPED_NOTICE =
  'A cash or check payment saved on this device is not confirmed. Open its entry form to see why. Do not record it again.';

export function withoutDeskPayments(detail: SyncFailedEventDetail): SyncFailedEventDetail {
  const payments = detail.mutations.filter(isDeskPaymentMutation);
  if (payments.length === 0) return detail;
  toast.warning(DESK_PAYMENT_STOPPED_NOTICE, { id: 'desk-payment-stopped' });
  const mutations = detail.mutations.filter(mutation => !isDeskPaymentMutation(mutation));
  return { ...detail, count: mutations.length, mutations };
}
