import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';

import { Button } from '@/components/ui/button';
import type { ReportDefinition } from '@/lib/reports/types';
import { getShowHomeHref } from '@/features/show-map/cockpit/cockpitRoutes';

import { REPORT_WHY, REPORTS_ALSO_ON_SHOW_DESK, reportCardName } from './reportCardCopy';

interface SelectedReportHeaderProps {
  report: ReportDefinition | undefined;
  showId: string | undefined;
  /** The scope Print and Download act on. */
  scopeParts?: string[] | undefined;
  /** Phone only: back to the list, at the same spot and search. */
  onChangeReport?: (() => void) | undefined;
}

/**
 * MYK9-3251: the selected report's title, its one line of guidance and the Show Desk shortcut,
 * said once here instead of on every row, then the exact scope Print and Download will use.
 */
export function SelectedReportHeader({
  report,
  showId,
  scopeParts,
  onChangeReport,
}: SelectedReportHeaderProps) {
  if (!report) return null;
  return (
    <div className="mb-3 space-y-2" data-testid="selected-report-header">
      {onChangeReport && (
        <Button
          type="button"
          variant="outline"
          className="min-h-11 lg:hidden"
          onClick={onChangeReport}
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Change report
        </Button>
      )}
      <h2 className="text-xl font-semibold">{reportCardName(report)}</h2>
      <p className="text-sm text-muted-foreground">
        {REPORT_WHY[report.id]}
        {showId && REPORTS_ALSO_ON_SHOW_DESK.has(report.id) && (
          <>
            {' '}
            <Link
              to={getShowHomeHref({ showId, state: { selectedDays: [], statuses: [] } })}
              className="inline-flex min-h-11 items-center underline underline-offset-4 hover:text-foreground"
            >
              Also on Show Desk, per class
            </Link>
          </>
        )}
      </p>
      {scopeParts && scopeParts.length > 0 && !report.pdfOnly && (
        <p className="text-sm" data-testid="report-print-scope">
          <span className="font-semibold">Will print (matches the preview):</span>{' '}
          {scopeParts.join(' · ')}
        </p>
      )}
    </div>
  );
}
