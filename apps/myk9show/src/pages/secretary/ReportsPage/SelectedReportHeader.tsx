import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { ReportDefinition } from '@/lib/reports/types';
import { getShowHomeHref } from '@/features/show-map/cockpit/cockpitRoutes';

import { REPORT_WHY, REPORTS_ALSO_ON_SHOW_DESK, reportCardName } from './reportCardCopy';

export type FinancialView = 'show' | 'trial';

interface SelectedReportHeaderProps {
  report: ReportDefinition | undefined;
  showId: string | undefined;
  /** The scope Print and Download act on; omitted while the trial entries view is shown. */
  scopeParts?: string[] | undefined;
  financialView: FinancialView;
  onFinancialViewChange: (view: FinancialView) => void;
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
  financialView,
  onFinancialViewChange,
  onChangeReport,
}: SelectedReportHeaderProps) {
  if (!report) return null;
  const isFinancial = report.id === 'financial-report';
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
      {isFinancial && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Financial view">
          {(
            [
              ['show', 'Financial Report'],
              ['trial', 'Trial entries and fees'],
            ] as const
          ).map(([view, label]) => (
            <button
              key={view}
              type="button"
              aria-pressed={financialView === view}
              onClick={() => onFinancialViewChange(view)}
              className={cn(
                'inline-flex min-h-11 items-center rounded-full border px-4 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                financialView === view
                  ? 'border-primary/30 bg-primary/10 text-primary'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {scopeParts && scopeParts.length > 0 && (
        <p className="text-sm" data-testid="report-print-scope">
          <span className="font-semibold">
            {report.pdfOnly ? 'Will download (matches the preview):' : 'Will print (matches the preview):'}
          </span>{' '}
          {scopeParts.join(' · ')}
        </p>
      )}
    </div>
  );
}
