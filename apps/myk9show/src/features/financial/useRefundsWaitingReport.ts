import { useMemo } from 'react';
import { useRefetchOnChange } from './useRefetchOnChange';
import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '@/lib/queryClient';
import type { ReportAsyncData } from '@/lib/reports/types';
import { readinessOf, type ReadinessQuery } from '@/hooks/queries/reportReadiness';
import { getEntriesForShow } from '@/services/database/entries';
import { mapSecretaryEntryToEntryManagementEntry } from '@/hooks/useEntryManagementData';
import { withEntryManagementMoneyRoots } from '@/features/financial/entryManagementMoneyRoots';
import {
  findExhibitorRefundsWaiting,
  type RefundsWaiting,
} from '@/features/waiting-for-you/refundsToDecide';

const NOTHING: RefundsWaiting = { byEntryId: new Map(), unknown: 0 };

/** The Entries page's own read and mapping, so the report and the Pulls list see one row set. */
async function fetchRefundsWaiting(showId: string): Promise<RefundsWaiting> {
  const { data, error } = await getEntriesForShow(showId);
  if (error || !data) throw new Error('Refunds waiting: entries were not read');
  return findExhibitorRefundsWaiting(
    withEntryManagementMoneyRoots(data.map(entry => mapSecretaryEntryToEntryManagementEntry(entry)))
  );
}

/**
 * MYK9-3831: the Financial Report's refunds waiting for a decision. The saved decisions are
 * read online; when they cannot be, the report says so rather than leaving the amount out
 * silently. A failed read settles, so it never blocks Print.
 */
export function useRefundsWaitingReport(
  showId: string | undefined,
  enabled: boolean,
  /** The report's own source rows; a change reads the list again. */
  sourceKey?: unknown
): {
  hosted: { refundsWaiting?: ReportAsyncData<RefundsWaiting> };
  readiness: ReadinessQuery[];
  refetch: () => void;
} {
  const active = enabled && Boolean(showId);
  const query = useQuery({
    queryKey: queryKeys.showRefundsWaiting(showId ?? ''),
    queryFn: () => fetchRefundsWaiting(showId as string),
    enabled: active,
    // Replica-first, so it runs offline and reports unknown decisions itself.
    networkMode: 'always',
    retry: false,
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: 'always',
  });
  const { data, isError, isFetching, refetch } = query;

  useRefetchOnChange(sourceKey, active, refetch);

  const settled = isError || (data !== undefined && !isFetching);
  const refundsWaiting = useMemo<ReportAsyncData<RefundsWaiting> | undefined>(
    () =>
      active
        ? { data: isError ? NOTHING : (data ?? NOTHING), isLoading: !settled, isError }
        : undefined,
    [active, data, isError, settled]
  );

  return {
    hosted: refundsWaiting ? { refundsWaiting } : {},
    readiness: active ? [readinessOf(query, { hasData: settled, isError: false })] : [],
    refetch: () => {
      if (active) void refetch();
    },
  };
}
