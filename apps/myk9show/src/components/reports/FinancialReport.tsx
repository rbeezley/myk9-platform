import React from 'react';
import { getRegistrySportName } from '@/features/registries';
import { formatTrialLabel } from '@myk9/core';
import type { ReportProps } from '@/lib/reports/types';
import {
  buildFinancialLineClassLabeler,
  groupFinancialLinesByPayer,
} from './financialReportSections';
import { formatFee } from '@/utils/format';
import { formatArmbandDisplay } from '@/utils/armbandUtils';
// Wired to the shared financial source of truth (unified-financial-dashboard,
// MYK9-54, task 2.5). The barrel re-exports the SAME closeout math from
// financialReportTotals; the renderer stays synchronous and pure. Since MYK9-2708
// it also prints pulled and withdrawn entries whose own row settles their money
// (desk refunds recorded on the entry form are MYK9-2710); parity is guarded
// by financialReportParity.test.ts.
import {
  calculateFinancialReportTotals,
  type FinancialReportBucket,
  type FinancialReportLine,
} from '@/features/financial';

export const FinancialReport: React.FC<ReportProps> = ({
  showName,
  organization,
  showDates,
  entries,
}) => {
  const totals = calculateFinancialReportTotals(entries);

  const orgTitle = organization
    ? `${organization} ${getRegistrySportName(organization)}`
    : getRegistrySportName(organization);

  // MYK9-2723: sections follow who paid (the entry form's person), not the handler.
  const sections = groupFinancialLinesByPayer(totals.lines);
  const classLabel = buildFinancialLineClassLabeler(totals.lines);

  const header = (
    <div className="report-header">
      <div className="report-logo">myK9Show</div>
      <h1 className="report-title">{orgTitle} Financial Report</h1>
      {showName && <p className="report-subtitle">{showName}</p>}
      {showDates && <p className="report-subtitle">{showDates}</p>}
      <p className="report-subtitle">Current Entries</p>
    </div>
  );

  const unresolvedWarning = totals.unresolvedMoneyRoots.length > 0 && (
    <p role="status" className="report-warning">
      {totals.unresolvedMoneyRoots.length === 1
        ? "1 entry's fee and payment could not be matched to the run that earned them, so they are not included below."
        : `${totals.unresolvedMoneyRoots.length} entries' fees and payments could not be matched to the runs that earned them, so they are not included below.`}{' '}
      This happens when a dog was moved up from a class outside this report — run it at show scope —
      or when a superseded entry has no live entry to carry it.
    </p>
  );

  if (totals.lines.length === 0) {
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

      {totals.lines.some(line => !line.countsAsEntry) && (
        <p className="report-subtitle">
          Entry counts include only dogs still entered. The money columns also include fees kept or
          refunded for pulled, withdrawn and not accepted dogs.
        </p>
      )}

      <FinancialSummaryTable summary={totals.summary} />

      <BreakdownTable
        title="Payment Method Breakdown"
        rows={totals.paymentBreakdown}
        showOutstanding
      />

      {totals.trialBreakdown.length > 1 && (
        <BreakdownTable title="Trial Breakdown" rows={totals.trialBreakdown} showOutstanding />
      )}

      {sections.map(({ key, payer, lines: exhibitorEntries, netRetained: subtotal }) => {
        return (
          <div key={key} className="catalog-exhibitor-group">
            <div className="catalog-exhibitor-header">{payer}</div>
            <table className="report-table">
              <thead>
                <tr>
                  <th>Dog</th>
                  <th>Armband</th>
                  <th>Trial</th>
                  <th>Class</th>
                  <th>Status</th>
                  <th>Method</th>
                  <th>Gross</th>
                  <th>Discount</th>
                  <th>Refund</th>
                  <th>Outstanding</th>
                  <th>Net</th>
                </tr>
              </thead>
              <tbody>
                {exhibitorEntries.map(line => (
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
                    <td>{classLabel(line.entry)}</td>
                    <td>{formatLineStatus(line)}</td>
                    <td>{line.paymentLabel}</td>
                    <td>{formatFee(line.gross)}</td>
                    <td>{line.discount > 0 ? formatFee(line.discount) : '—'}</td>
                    <td>{line.refunded > 0 ? formatFee(line.refunded) : '—'}</td>
                    <td>{line.outstanding > 0 ? formatFee(line.outstanding) : '—'}</td>
                    <td>{formatFee(line.netRetained)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="catalog-exhibitor-subtotal">
              {payer} Net Retained: {formatFee(subtotal)}
            </div>
          </div>
        );
      })}

      <div className="report-grand-total">
        Net Retained: {formatFee(totals.summary.netRetained)}
      </div>
    </div>
  );
};

function FinancialSummaryTable({ summary }: { summary: FinancialReportBucket }) {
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
          <td>{summary.count}</td>
          <td>{formatFee(summary.gross)}</td>
          <td>{formatFee(summary.discount)}</td>
          <td>{formatFee(summary.waived)}</td>
          <td>{formatFee(summary.collected)}</td>
          <td>{formatFee(summary.refunded)}</td>
          <td>{formatFee(summary.outstanding)}</td>
          <td>{formatFee(summary.netRetained)}</td>
        </tr>
      </tbody>
    </table>
  );
}

function BreakdownTable({
  title,
  rows,
  showOutstanding = false,
}: {
  title: string;
  rows: FinancialReportBucket[];
  showOutstanding?: boolean;
}) {
  if (rows.length === 0) return null;

  return (
    <div className="catalog-exhibitor-group">
      <div className="catalog-exhibitor-header">{title}</div>
      <table className="report-table">
        <thead>
          <tr>
            <th>Group</th>
            <th>Entries</th>
            <th>Gross</th>
            <th>Discount</th>
            <th>Free entries</th>
            <th>Collected</th>
            <th>Refunded</th>
            {showOutstanding && <th>Outstanding</th>}
            <th>Net</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(row => (
            <tr key={row.label}>
              <td>{row.label}</td>
              <td>{row.count}</td>
              <td>{formatFee(row.gross)}</td>
              <td>{row.discount > 0 ? formatFee(row.discount) : '—'}</td>
              <td>{row.waived > 0 ? formatFee(row.waived) : '—'}</td>
              <td>{formatFee(row.collected)}</td>
              <td>{row.refunded > 0 ? formatFee(row.refunded) : '—'}</td>
              {showOutstanding && <td>{row.outstanding > 0 ? formatFee(row.outstanding) : '—'}</td>}
              <td>{formatFee(row.netRetained)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// MYK9-2708: a line that carries money but is not an entry says why.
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
