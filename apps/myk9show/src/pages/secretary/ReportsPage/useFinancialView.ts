import { useCallback, useState } from 'react';
import type { FinancialView } from './SelectedReportHeader';

export function nonEmptyParam(params: URLSearchParams, key: string): string | undefined {
  const value = params.get(key)?.trim();
  return value ? value : undefined;
}

/**
 * The report a Reports address asks for. A Trial financials link (`financialsTrial`) with no
 * `report` names the Financial Report: on first load and on every later navigation (Back too).
 */
export function requestedReportParam(params: URLSearchParams): string | null {
  return (
    params.get('report') ?? (nonEmptyParam(params, 'financialsTrial') ? 'financial-report' : null)
  );
}

/**
 * The Financial Report's two views (MYK9-3251). The Trial entries and fees view has its own trial
 * pick (`financialsTrial`): it must not move the scope of the report, and `trialId` keeps meaning
 * the report's trial. Each link names its own view; a link without `financialsTrial` opens the
 * report itself, whatever view was left open.
 */
export function useFinancialView(searchParams: URLSearchParams) {
  const [financialsTrialId, setFinancialsTrialId] = useState<string>(
    () => nonEmptyParam(searchParams, 'financialsTrial') ?? 'all'
  );
  const [financialView, setFinancialView] = useState<FinancialView>(() =>
    nonEmptyParam(searchParams, 'financialsTrial') ? 'trial' : 'show'
  );
  const followLink = useCallback((linkParams: URLSearchParams) => {
    const linkedTrial = nonEmptyParam(linkParams, 'financialsTrial');
    setFinancialView(linkedTrial ? 'trial' : 'show');
    if (linkedTrial) setFinancialsTrialId(linkedTrial);
  }, []);
  return { financialView, setFinancialView, financialsTrialId, setFinancialsTrialId, followLink };
}
