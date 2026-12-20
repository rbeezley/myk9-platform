import { useEffect, useState } from 'react';
import { getReportById } from '@/lib/reports/reportRegistry';
import { requestedReportParam } from './useFinancialView';

const EDIT_PANEL_PARAMS = ['edit', 'editTab', 'editFocus'];

function withoutEditPanelParams(search: string): string {
  const params = new URLSearchParams(search);
  for (const key of EDIT_PANEL_PARAMS) params.delete(key);
  return params.toString();
}

type RequestedReport = NonNullable<ReturnType<typeof getReportById>>;

/**
 * A launcher row (Run order, Financial report...) navigates to the Reports page while it is
 * already mounted: follow it. Keyed on the navigation itself, not on the address, so choosing the
 * row already showing (or one whose link names a different scope) still counts, and picking a
 * card on the page (no navigation) never does. The link names its own scope, or none: the caller
 * must replace the old report's trial, class and dog, which the new report may not even show a
 * control for. Opening or closing the Edit show panel moves the address too (and the shell strips
 * its own params straight after): that is not a request for a report.
 */
export function useFollowReportNavigation({
  locationKey,
  searchParams,
  focusControls,
  onRequested,
}: {
  locationKey: string;
  searchParams: URLSearchParams;
  focusControls: () => void;
  onRequested: (report: RequestedReport, params: URLSearchParams) => void;
}): void {
  const [seenLocationKey, setSeenLocationKey] = useState(locationKey);
  const [seenSearch, setSeenSearch] = useState(searchParams.toString());
  const [followed, setFollowed] = useState(0);
  if (seenLocationKey !== locationKey) {
    setSeenLocationKey(locationKey);
    const search = searchParams.toString();
    setSeenSearch(search);
    const onlyEditPanelMoved =
      search !== seenSearch &&
      withoutEditPanelParams(search) === withoutEditPanelParams(seenSearch);
    const requested = onlyEditPanelMoved
      ? undefined
      : getReportById(requestedReportParam(searchParams) ?? '');
    if (requested?.enabled) {
      onRequested(requested, searchParams);
      setFollowed(count => count + 1);
    }
  }
  useEffect(() => {
    if (followed > 0) focusControls();
  }, [followed, focusControls]);
}
