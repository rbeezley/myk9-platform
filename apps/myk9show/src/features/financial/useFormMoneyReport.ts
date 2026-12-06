import { useEffect, useMemo, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '@/lib/queryClient';
import type { ReportAsyncData } from '@/lib/reports/types';
import { readinessOf, type ReadinessQuery } from '@/hooks/queries/reportReadiness';
import type { FormMoneyRead } from './formMoneyRead';
import { fetchFinancialReportForms, MoneyLinksRefusedError } from './financialReportForms';

/** Placeholder while nothing was read; `isLoading` or `isError` always says so. */
const EMPTY_READ: FormMoneyRead = {
  rows: [],
  unmatchedRefundCents: 0,
  serviceFeeRefundedCents: 0,
  formlessEntryIds: [],
  classRefundEntryIds: [],
};

/**
 * MYK9-2710 (owner decision 5): the Financial Report's money is one online read. A failed or
 * offline read settles, so the report prints that money totals need a connection.
 */
export function useFormMoneyReport(
  showId: string | undefined,
  enabled: boolean,
  /**
   * The report's own source rows (the replicated entries). When they change, another desk
   * recorded something, so the money is read again before Print (Codex 4869 r2).
   */
  sourceKey?: unknown
): {
  /** `{ formMoney }` for the report props, or `{}` when the report does not print money. */
  hosted: { formMoney?: ReportAsyncData<FormMoneyRead> & { refused?: boolean } };
  /** Empty when the report does not print money. */
  readiness: ReadinessQuery[];
  refetch: () => void;
} {
  const active = enabled && Boolean(showId);
  const query = useQuery({
    queryKey: queryKeys.showFinancialReportForms(showId ?? ''),
    queryFn: () => fetchFinancialReportForms(showId as string),
    enabled: active,
    retry: false,
    // Money changes at the desk all day: never print a cached answer.
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: 'always',
  });

  const { data, isLoading, refetch } = query;

  // The entry lines refreshed: read the money again so the two match. Skips the first render,
  // which the mount read already covers.
  const lastSource = useRef(sourceKey);
  useEffect(() => {
    if (lastSource.current === sourceKey) return;
    lastSource.current = sourceKey;
    if (active) void refetch();
  }, [active, sourceKey, refetch]);

  const failed = query.isError || query.fetchStatus === 'paused';
  // A refresh in flight holds Print: the answer on screen may be older than the lines.
  const refreshing = query.isFetching && !failed;
  const refused = query.error instanceof MoneyLinksRefusedError;
  const formMoney = useMemo<(ReportAsyncData<FormMoneyRead> & { refused?: boolean }) | undefined>(
    () =>
      active
        ? {
            // A failed, refused or paused refresh never prints the last answer: React Query keeps
            // the previous data, but the server did not certify it now (Codex 4869 r1).
            data: failed ? EMPTY_READ : (data ?? EMPTY_READ),
            isLoading: (isLoading || refreshing) && !failed,
            isError: failed,
            refused,
          }
        : undefined,
    [active, data, isLoading, refreshing, failed, refused]
  );

  return {
    hosted: formMoney ? { formMoney } : {},
    readiness: active
      ? [
          readinessOf(query, {
            hasData: (data !== undefined && !refreshing) || failed,
            isError: false,
          }),
        ]
      : [],
    refetch: () => {
      if (active) void refetch();
    },
  };
}
