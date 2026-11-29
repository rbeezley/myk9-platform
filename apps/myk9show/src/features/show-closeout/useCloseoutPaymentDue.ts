import { useMemo } from 'react';
import type { SecretaryEntry } from '@/services/database/entries';
import { mapSecretaryEntryToEntryManagementEntry } from '@/hooks/useEntryManagementData';
import { withEntryManagementMoneyRoots } from '@/features/financial/entryManagementMoneyRoots';
import { formMoneyUnknown } from '@/components/entries/management/enrollmentPayment';
import {
  getShowRegistrationQueueCounts,
  groupEntriesByShowRegistration,
} from '@/components/entries/management/showRegistrationProjection';
import type { FlaggedPullsEntriesQuery } from './useCloseoutFlaggedPulls';
import type { PaymentDueRead } from './paymentDue';

/**
 * Entry forms the Entries list puts in its "Payment due" queue (MYK9-2552): the same mapping,
 * money roots and grouping the list builds from the same `getEntriesForShow` rows.
 *
 * `'unknown'` when any form's payment record is not in the read (`formMoneyUnknown`, MYK9-1968):
 * the enrollments read comes back empty offline or on an error without failing the entries read,
 * so a count from those rows could say "nothing owed" for money it never saw.
 */
export function countPaymentDueForms(entries: readonly SecretaryEntry[]): number | 'unknown' {
  const mapped = withEntryManagementMoneyRoots(
    entries.map(entry => mapSecretaryEntryToEntryManagementEntry(entry))
  );
  const groups = groupEntriesByShowRegistration(mapped);
  if (groups.some(formMoneyUnknown)) return 'unknown';
  return getShowRegistrationQueueCounts(groups)['payment-due'];
}

/**
 * The Finish list's and the close step's payment read, from the entries query each already holds.
 * Same states as `useCloseoutFlaggedPulls`: a latest read that did not succeed is `failed`, even
 * with older rows cached, so a stale count is never shown as current.
 */
export function useCloseoutPaymentDue(query: FlaggedPullsEntriesQuery): PaymentDueRead {
  const { data, isError, isLoading, failureCount } = query;
  const formCount = useMemo(() => (data ? countPaymentDueForms(data) : null), [data]);
  return useMemo<PaymentDueRead>(() => {
    if (isError || failureCount > 0) return { status: 'failed' };
    if (formCount === null) return { status: isLoading ? 'loading' : 'failed' };
    if (formCount === 'unknown') return { status: 'failed' };
    return { status: 'read', formCount };
  }, [failureCount, formCount, isError, isLoading]);
}
