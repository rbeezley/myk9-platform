import { formatTrialLabel } from '@myk9/core';
import type { FormMoneyRead } from '@/features/financial/formMoneyRead';
import type { RefundsWaiting } from '@/features/waiting-for-you/refundsToDecide';
import type { ReportEntry } from '@/lib/reports/types';
import { buildFinancialReportModel, formatLineStatus } from './financialReportModel';
import { formatFinancialLineClass } from './financialReportSections';

export const FINANCIAL_EXPORT_COLUMNS = [
  'Dog',
  'Owner',
  'Handler',
  'Trial',
  'Class',
  'Entry Fee',
  'Discount',
  'Payment Status',
  'Free entry',
  'Free entry reason',
] as const;

export type FinancialExportColumn = (typeof FINANCIAL_EXPORT_COLUMNS)[number];

/** One row per dog line the printed Financial Report lists, in its order and its words. */
export function buildFinancialReportCsvRows(
  entries: ReportEntry[],
  read: FormMoneyRead,
  waiting: RefundsWaiting | undefined
): Array<Record<FinancialExportColumn, string>> {
  const { sections } = buildFinancialReportModel(entries, read);
  return sections.flatMap(section =>
    section.lines.map(line => {
      const { entry } = line;
      return {
        Dog: entry.callName,
        // An owner whose name has not hydrated reads as Unknown, never as an empty cell.
        Owner: entry.ownerName || 'Unknown',
        Handler: entry.handler || '',
        Trial:
          entry.trialName || entry.trialNumber
            ? formatTrialLabel({ name: entry.trialName, trialNumber: entry.trialNumber })
            : '',
        Class: formatFinancialLineClass(entry),
        'Entry Fee': line.gross.toFixed(2),
        Discount: line.discount.toFixed(2),
        'Payment Status': formatLineStatus(line, section.row, waiting),
        'Free entry': line.freeEntry ? 'Yes' : 'No',
        'Free entry reason': line.freeEntryReason ?? '',
      };
    })
  );
}
