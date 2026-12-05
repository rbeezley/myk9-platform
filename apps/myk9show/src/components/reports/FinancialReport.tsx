import React from 'react';
import { getRegistrySportName } from '@/features/registries';
import { formatTrialLabel } from '@myk9/core';
import type { ReportProps } from '@/lib/reports/types';
import { formatReportDate } from '@/lib/reports/reportUtils';
import { formatFinancialLineClass } from './financialReportSections';
import { buildFinancialReportFormSections } from './financialReportForms';
import {
  FormFooter,
  MethodBreakdownTable,
  MoneyNotIncluded,
  MoneyUnavailable,
  TrialRollupTable,
} from './FinancialReportMoney';
import { formatFee } from '@/utils/format';
import { formatArmbandDisplay } from '@/utils/armbandUtils';
import {
  buildFormMoneyMethodBreakdown,
  buildFormMoneySummary,
  buildFormMoneyTrialRollup,
  type FormMoneySummary,
} from '@/features/financial/formMoney';
// MYK9-2710: a dog's line lists its run and its fee; the money (collected, refunded,
// outstanding, net) is the entry form's, read once from the server by
// `financial_report_forms` and printed in each form's footer and the summary.
import {
  buildFinancialReportLines,
  listUnresolvedMoneyRoots,
  type FinancialReportLine,
} from './financialReportTotals';

interface FeeTotals {
  count: number;
  gross: number;
  discount: number;
  waived: number;
}

function sumFees(lines: readonly FinancialReportLine[]): FeeTotals {
  const totals: FeeTotals = { count: 0, gross: 0, discount: 0, waived: 0 };
  for (const line of lines) {
    if (line.countsAsEntry) totals.count += 1;
    totals.gross += line.gross;
    totals.discount += line.discount;
    totals.waived += line.waived;
  }
  return totals;
}

export const FinancialReport: React.FC<ReportProps> = ({
  showName,
  organization,
  showDates,
  entries,
  allTrials = [],
  formMoney,
}) => {
  const orgTitle = organization
    ? `${organization} ${getRegistrySportName(organization)}`
    : getRegistrySportName(organization);

  const header = (
    <div className="report-header">
      <div className="report-logo">myK9Show</div>
      <h1 className="report-title">{orgTitle} Financial Report</h1>
      {showName && <p className="report-subtitle">{showName}</p>}
      {showDates && <p className="report-subtitle">{showDates}</p>}
      <p className="report-subtitle">Current Entries</p>
    </div>
  );

  if (formMoney?.isLoading) {
    return (
      <div className="report-page">
        {header}
        <p role="status">Loading money totals...</p>
      </div>
    );
  }
  // Owner decision 5: no read, no money. Never print $0 for money that was not read.
  if (!formMoney || formMoney.isError) {
    return (
      <div className="report-page">
        {header}
        <MoneyUnavailable />
      </div>
    );
  }

  const { rows, serviceFeeRefundedCents, formlessDeskEntryIds } = formMoney.data;
  const { lines, attribution } = buildFinancialReportLines(entries);
  const sections = buildFinancialReportFormSections(lines, rows, formlessDeskEntryIds);
  const printed = sections.flatMap(section => section.lines);
  const fees = sumFees(printed);
  const money = buildFormMoneySummary(rows);
  const unresolved = listUnresolvedMoneyRoots(
    attribution,
    new Set(printed.map(line => line.entry.id))
  );

  const trialById = new Map(allTrials.map(trial => [trial.id, trial]));
  const trialLabel = (trialId: string) => {
    const trial = trialById.get(trialId);
    if (!trial) return 'Trial';
    const name = formatTrialLabel({ name: trial.name, trialNumber: trial.trialNumber });
    return trial.date ? `${name} (${formatReportDate(trial.date)})` : name;
  };

  const unresolvedWarning = unresolved.length > 0 && (
    <p role="status" className="report-warning">
      {unresolved.length === 1
        ? "1 entry's fee could not be matched to the run that earned it."
        : `${unresolved.length} entries' fees could not be matched to the runs that earned them.`}{' '}
      This happens when a dog was moved up from a class outside this report, or when a superseded
      entry has no live entry to carry it. The money totals come from the entry forms and are not
      affected.
    </p>
  );

  if (sections.length === 0) {
    return (
      <div className="report-page">
        {header}
        {unresolvedWarning}
        <p className="report-empty-state">No entries match the selected filter.</p>
      </div>
    );
  }

  return (
    <div className="report-page">
      {header}

      {unresolvedWarning}

      {printed.some(line => !line.countsAsEntry) && (
        <p className="report-subtitle">
          Entry counts include only dogs still entered. Pulled, withdrawn and not accepted dogs
          print when their entry form holds money.
        </p>
      )}

      <MoneyNotIncluded
        formlessEntries={formlessDeskEntryIds.length}
        serviceFeeRefundedCents={serviceFeeRefundedCents}
      />

      <FinancialSummaryTable fees={fees} money={money} />

      <MethodBreakdownTable rows={buildFormMoneyMethodBreakdown(rows)} />

      <TrialRollupTable rows={buildFormMoneyTrialRollup(rows)} trialLabel={trialLabel} />

      {sections.map(section => (
        <div key={section.key} className="catalog-exhibitor-group">
          <div className="catalog-exhibitor-header">
            {section.payer}
            {section.confirmationNumber && ` · Entry form ${section.confirmationNumber}`}
          </div>
          {section.lines.length > 0 && <FeeLinesTable lines={section.lines} />}
          {section.row && section.footer && (
            <FormFooter payer={section.payer} footer={section.footer} row={section.row} />
          )}
        </div>
      ))}

      <div className="report-grand-total">Net Retained: {formatFee(money.net)}</div>
    </div>
  );
};

function FeeLinesTable({ lines }: { lines: FinancialReportLine[] }) {
  return (
    <table className="report-table">
      <thead>
        <tr>
          <th>Dog</th>
          <th>Armband</th>
          <th>Trial</th>
          <th>Class</th>
          <th>Status</th>
          <th>Gross</th>
          <th>Discount</th>
        </tr>
      </thead>
      <tbody>
        {lines.map(line => (
          <tr key={line.entry.id}>
            <td>{line.entry.callName}</td>
            <td>{formatArmbandDisplay(line.entry.armband)}</td>
            <td>
              {line.entry.trialName || line.entry.trialNumber
                ? formatTrialLabel({
                    name: line.entry.trialName,
                    trialNumber: line.entry.trialNumber,
                  })
                : '—'}
            </td>
            <td>{formatFinancialLineClass(line.entry)}</td>
            <td>{formatLineStatus(line)}</td>
            <td>{formatFee(line.gross)}</td>
            <td>{line.discount > 0 ? formatFee(line.discount) : '—'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function FinancialSummaryTable({ fees, money }: { fees: FeeTotals; money: FormMoneySummary }) {
  return (
    <table className="report-table">
      <thead>
        <tr>
          <th>Entries</th>
          <th>Gross Fees</th>
          <th>Discounts</th>
          <th>Free entries</th>
          <th>Collected</th>
          <th>Refunded</th>
          <th>Outstanding</th>
          <th>Net Retained</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>{fees.count}</td>
          <td>{formatFee(fees.gross)}</td>
          <td>{formatFee(fees.discount)}</td>
          <td>{formatFee(fees.waived)}</td>
          <td>{formatFee(money.collected)}</td>
          <td>{formatFee(money.refunded)}</td>
          <td>{formatFee(money.outstanding)}</td>
          <td>{formatFee(money.net)}</td>
        </tr>
      </tbody>
    </table>
  );
}

// MYK9-2708: a line that is not an entry says why.
const NOT_COUNTED_LABELS: Record<string, string> = {
  scratched: 'Pulled',
  withdrawn: 'Withdrawn',
};

function formatLineStatus(line: FinancialReportLine): string {
  const payment = formatStatus(line.paymentStatus);
  if (line.countsAsEntry) return payment;
  const why =
    NOT_COUNTED_LABELS[line.entry.entryStatus?.trim().toLowerCase() ?? ''] ?? 'Not accepted';
  return `${payment} · ${why}`;
}

function formatStatus(status: string | null | undefined): string {
  if (!status) return 'Unknown';
  return status
    .split('_')
    .map(part => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}
