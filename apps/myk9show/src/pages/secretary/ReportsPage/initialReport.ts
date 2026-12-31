import { getReportById } from '@/lib/reports/reportRegistry';

const DEFAULT_REPORT_ID = 'check-in-sheet';

export interface InitialReportScope {
  trialId: string;
  classId: string;
  dogId: string;
}

/** Keeps the deep-link logic verifiable without asserting against SelectValue render internals. */
export function resolveInitialReportId(queryParam: string | null): string {
  if (!queryParam) return DEFAULT_REPORT_ID;
  const candidate = getReportById(queryParam);
  return candidate?.enabled ? queryParam : DEFAULT_REPORT_ID;
}

export function resolveInitialReportScope(params: URLSearchParams): InitialReportScope {
  return {
    trialId: nonEmptyParam(params, 'trialId') ?? 'all',
    classId: nonEmptyParam(params, 'classId') ?? 'all',
    dogId: nonEmptyParam(params, 'dogId') ?? 'all',
  };
}

export function nonEmptyParam(params: URLSearchParams, key: string): string | undefined {
  const value = params.get(key)?.trim();
  return value ? value : undefined;
}

/**
 * The report a Reports address asks for. An old Trial financials link (`financialsTrial`) with
 * no `report` opens the Financial Report, which now holds those figures (MYK9-3831).
 */
export function requestedReportParam(params: URLSearchParams): string | null {
  return (
    params.get('report') ?? (nonEmptyParam(params, 'financialsTrial') ? 'financial-report' : null)
  );
}
