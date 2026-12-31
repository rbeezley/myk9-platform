import { useState } from 'react';
import { Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ExportColumnsDialog } from '@/components/common/ExportColumnsDialog';
import {
  buildFinancialReportCsvRows,
  FINANCIAL_EXPORT_COLUMNS,
  type FinancialExportColumn,
} from '@/components/reports/financialReportCsv';
import type { ReportDefinition } from '@/lib/reports/types';
import type { Show } from '@/types/show-types';
import type { DbClass, DbEntry, DbTrial } from '@/types/database-mappings';
import { exportRowsCsv } from '@/utils/downloadCsv';
import { buildShowReportProps } from './reportDataMapping';
import type { HostedReportData } from './useHostedReportData';

interface FinancialReportExportProps {
  report: ReportDefinition | undefined;
  show: Show | null;
  trials: DbTrial[] | null | undefined;
  classes: DbClass[] | null | undefined;
  entries: DbEntry[] | null | undefined;
  trialId: string;
  classId: string;
  dogId: string;
  sortOrder: string;
  hosted: HostedReportData;
  /** The report itself is ready to print. */
  ready: boolean;
}

/**
 * MYK9-3831: Export CSV on the Financial Report. It lists the dogs the printed report lists,
 * so it waits for the same money read: without it the report does not know who they are.
 */
export function FinancialReportExport({
  report,
  show,
  hosted,
  ready,
  ...scope
}: FinancialReportExportProps) {
  const [dialogOpen, setDialogOpen] = useState(false);
  const { formMoney, refundsWaiting } = hosted;
  const canExport =
    Boolean(report && show) &&
    ready &&
    formMoney !== undefined &&
    !formMoney.isError &&
    !formMoney.isLoading &&
    // A file cannot carry the report's "decisions did not load" warning, so it is not written.
    refundsWaiting !== undefined &&
    !refundsWaiting.isError &&
    !refundsWaiting.isLoading &&
    (refundsWaiting.data?.unknown ?? 0) === 0;

  const handleExport = (columns: readonly string[]) => {
    if (!report || !show || !formMoney) return;
    const props = buildShowReportProps({
      report,
      show,
      ...scope,
      trials: scope.trials ?? [],
      classes: scope.classes ?? [],
      entries: scope.entries ?? [],
    });
    const rows = buildFinancialReportCsvRows(
      props.entries ?? [],
      formMoney.data,
      refundsWaiting?.data,
      props.allTrials
    );
    exportRowsCsv(
      'financial-report',
      columns,
      rows.map(row => columns.map(column => row[column as FinancialExportColumn]))
    );
  };

  return (
    <>
      <Button
        type="button"
        variant="outline"
        className="w-full sm:w-auto"
        disabled={!canExport}
        onClick={() => setDialogOpen(true)}
      >
        <Download className="h-4 w-4" aria-hidden="true" />
        Export CSV
      </Button>
      <ExportColumnsDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        exportId="financial-report"
        title="Export payments"
        columns={FINANCIAL_EXPORT_COLUMNS}
        onConfirm={handleExport}
      />
    </>
  );
}
