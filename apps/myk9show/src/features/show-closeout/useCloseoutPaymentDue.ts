import { useMemo } from 'react';
import type { SecretaryEntry } from '@/services/database/entries';
import { mapSecretaryEntryToEntryManagementEntry } from '@/hooks/useEntryManagementData';
import { withEntryManagementMoneyRoots } from '@/features/financial/entryManagementMoneyRoots';
import {
  getShowRegistrationQueueCounts,
  groupEntriesByShowRegistration,
} from '@/components/entries/management/showRegistrationProjection';
import type { FlaggedPullsEntriesQuery } from './useCloseoutFlaggedPulls';
import type { PaymentDueRead } from './paymentDue';

/**
 * Entry forms the Entries list puts in its "Payment due" queue (MYK9-2552): the same mapping,
 * money roots and grouping the list builds from the same `getEntriesForShow` rows.
 */
export function countPaymentDueForms(entries: readonly SecretaryEntry[]): number {
  const mapped = withEntryManagementMoneyRoots(
    entries.map(entry => mapSecretaryEntryToEntryManagementEntry(entry))
  );
  return getShowRegistrationQueueCounts(groupEntriesByShowRegistration(mapped))['payment-due'];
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
    return { status: 'read', formCount };
  }, [failureCount, formCount, isError, isLoading]);
}
