import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '@/lib/queryClient';
import type { ReportAsyncData } from '@/lib/reports/types';
import { readinessOf, type ReadinessQuery } from '@/hooks/queries/reportReadiness';
import type { FormMoneyRow } from './formMoney';
import { fetchFinancialReportForms } from './financialReportForms';

/**
 * MYK9-2710 (owner decision 5): the Financial Report's money is one online read. A failed or
 * offline read settles, so the report prints that money totals need a connection.
 */
export function useFormMoneyReport(
  showId: string | undefined,
  enabled: boolean
): {
  /** `{ formMoney }` for the report props, or `{}` when the report does not print money. */
  hosted: { formMoney?: ReportAsyncData<FormMoneyRow[]> };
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
  const failed = query.isError || query.fetchStatus === 'paused';
  const formMoney = useMemo<ReportAsyncData<FormMoneyRow[]> | undefined>(
    () =>
      active
        ? {
            data: data ?? [],
            isLoading: isLoading && !failed,
            isError: failed && data === undefined,
          }
        : undefined,
    [active, data, isLoading, failed]
  );

  return {
    hosted: formMoney ? { formMoney } : {},
    readiness: active
      ? [readinessOf(query, { hasData: data !== undefined || failed, isError: false })]
      : [],
    refetch: () => {
      if (active) void refetch();
    },
  };
}
