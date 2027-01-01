import React from 'react';
import { getRegistrySportName } from '@/features/registries';
import { formatTrialLabel } from '@myk9/core';
import type { ReportProps } from '@/lib/reports/types';
import { formatFinancialLineClass } from './financialReportSections';
import { moneylessRunOutOfferIds, NO_ENTRY_FORM_SECTION } from './financialReportForms';
import {
  buildFinancialReportModel,
  formatLineStatus,
  sumFees,
  sumRefundsWaiting,
  type FeeTotals,
} from './financialReportModel';
import {
  DeskPaymentsNotInTotals,
  FormFooter,
  MethodBreakdownTable,
  MoneyNotIncluded,
  MoneyUnavailable,
} from './FinancialReportMoney';
import { formatFee } from '@/utils/format';
import { formatArmbandDisplay } from '@/utils/armbandUtils';
import { formatTrialOptionLabel } from '@/lib/reports/trialOptionLabel';
import type { RefundsWaiting } from '@/features/waiting-for-you/refundsToDecide';
import {
  buildFormMoneyMethodBreakdown,
  buildFormMoneySummary,
  CLUB_REFUND_LABEL,
  type FormMoneyRow,
  type FormMoneySummary,
} from '@/features/financial/formMoney';
// MYK9-2710: a dog's line lists its run and its fee; the money (collected, refunded,
// outstanding, net) is the entry form's, read once from the server by
// `financial_report_forms` and printed in each form's footer and the summary.
import { listUnresolvedMoneyRoots, type FinancialReportLine } from './financialReportTotals';
import { ReportBrand } from './ReportBrand';

export const REFUNDS_WAITING_NOT_LOADED =
  'Refund decisions did not load, so refunds waiting for a decision may be missing. Reconnect and open the report again.';

export const FORM_DETAILS_NOT_LOADED =
  'Some entry forms did not load, so their dogs show an Unknown status and Free entries may be short. The money totals are not affected. Restart the app to try again.';

export const FinancialReport: React.FC<ReportProps> = ({
  showName,
  organization,
  showDates,
  entries,
  formMoney,
  deskPaymentsOnDevice,
  refundsWaiting,
  allTrials,
}) => {
  const orgTitle = organization
    ? `${organization} ${getRegistrySportName(organization)}`
    : getRegistrySportName(organization);

  const header = (
    <div className="report-header">
      <ReportBrand />
      <h1 className="report-title">{orgTitle} Financial Report</h1>
      {showName && <p className="report-subtitle">{showName}</p>}
      {showDates && <p className="report-subtitle">{showDates}</p>}
      <p className="report-subtitle">Current Entries</p>
    </div>
  );
  const deskPayments = <DeskPaymentsNotInTotals tally={deskPaymentsOnDevice} />;

  if (formMoney?.isLoading || refundsWaiting?.isLoading) {
    return (
      <div className="report-page">
        {header}
        {deskPayments}
        <p role="status">Loading money totals...</p>
      </div>
    );
  }
  // Owner decision 5: no read, no money. Never print $0 for money that was not read.
  if (!formMoney || formMoney.isError) {
    return (
      <div className="report-page">
        {header}
        {deskPayments}
        <MoneyUnavailable refused={formMoney?.refused === true} />
      </div>
    );
  }

  const { rows, serviceFeeRefundedCents, formlessEntryIds } = formMoney.data;
  const { lines, attribution, sections, printed } = buildFinancialReportModel(
    entries,
    formMoney.data
  );
  const waiting = refundsWaiting?.data;
  const waitingAmount = sumRefundsWaiting(lines, waiting);
  // MYK9-3831: a list that could not be read is not the same as nothing waiting.
  const waitingUnknown = Boolean(refundsWaiting?.isError) || (waiting?.unknown ?? 0) > 0;
  const runOutOffers = moneylessRunOutOfferIds(lines);
  const fees = sumFees(printed);
  const money = buildFormMoneySummary(rows);
  const unresolved = listUnresolvedMoneyRoots(
    attribution,
    new Set(printed.map(line => line.entry.id))
  );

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

  // Codex 4869 r1: the server's count, not the printed lines, says money was left out; a
  // deleted formless entry has no line to print, and the notice shows in the empty state too.
  const notIncluded = (
    <MoneyNotIncluded
      formlessEntries={formlessEntryIds.filter(id => !runOutOffers.has(id)).length}
      formlessListed={
        sections.find(section => section.key === NO_ENTRY_FORM_SECTION)?.lines.length ?? 0
      }
      serviceFeeRefundedCents={serviceFeeRefundedCents}
    />
  );

  if (sections.length === 0) {
    return (
      <div className="report-page">
        {header}
        {deskPayments}
        {unresolvedWarning}
        {notIncluded}
        <p className="report-empty-state">No entries match the selected filter.</p>
      </div>
    );
  }

  return (
    <div className="report-page">
      {header}

      {deskPayments}

      {unresolvedWarning}

      {printed.some(line => line.statusUnknown) && (
        <p role="status" className="report-warning">
          {FORM_DETAILS_NOT_LOADED}
        </p>
      )}

      {printed.some(line => !line.countsAsEntry) && (
        <p className="report-subtitle">
          Entry counts include only dogs still entered. Pulled, withdrawn and not accepted dogs
          print when their entry form holds money.
        </p>
      )}

      {notIncluded}

      {waitingUnknown && (
        <p role="status" className="report-warning">
          {REFUNDS_WAITING_NOT_LOADED}
        </p>
      )}

      <FinancialSummaryTable fees={fees} money={money} waitingAmount={waitingAmount} />

      {allTrials && allTrials.length > 1 && (
        <FeesByTrialTable trials={allTrials} lines={printed} total={fees} />
      )}

      <MethodBreakdownTable rows={buildFormMoneyMethodBreakdown(rows)} />

      {sections.map(section => (
        <div key={section.key} className="catalog-exhibitor-group">
          <div className="catalog-exhibitor-header">
            {section.payer}
            {section.confirmationNumber && ` · Confirmation number ${section.confirmationNumber}`}
          </div>
          {section.lines.length > 0 && (
            <FeeLinesTable lines={section.lines} row={section.row} waiting={waiting} />
          )}
          {section.row && section.footer && (
            <FormFooter
              payer={section.payer}
              footer={section.footer}
              row={section.row}
              classRefunds={section.classRefunds}
            />
          )}
        </div>
      ))}

      <div className="report-grand-total">Net Retained: {formatFee(money.net)}</div>
    </div>
  );
};

function FeeLinesTable({
  lines,
  row,
  waiting,
}: {
  lines: FinancialReportLine[];
  row: FormMoneyRow | null;
  waiting: RefundsWaiting | undefined;
}) {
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
            <td>{formatLineStatus(line, row, waiting)}</td>
            <td>{formatFee(line.gross)}</td>
            <td>{line.discount > 0 ? formatFee(line.discount) : '—'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function FinancialSummaryTable({
  fees,
  money,
  waitingAmount,
}: {
  fees: FeeTotals;
  money: FormMoneySummary;
  waitingAmount: number;
}) {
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
          {money.clubRefunded > 0 && <th>{CLUB_REFUND_LABEL}</th>}
          <th>Outstanding</th>
          <th>Net Retained</th>
          {waitingAmount > 0 && <th>Refunds waiting for a decision</th>}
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
          {money.clubRefunded > 0 && <td>{formatFee(money.clubRefunded)}</td>}
          <td>{formatFee(money.outstanding)}</td>
          <td>{formatFee(money.net)}</td>
          {/* Beside Net Retained, not taken from it, until the CPA answers (MYK9-3831). */}
          {waitingAmount > 0 && <td>{formatFee(waitingAmount)}</td>}
        </tr>
      </tbody>
    </table>
  );
}

/** MYK9-3831: the report's own fees and counts, split by trial. Money is kept per form. */
function FeesByTrialTable({
  trials,
  lines,
  total,
}: {
  trials: NonNullable<ReportProps['allTrials']>;
  lines: FinancialReportLine[];
  total: FeeTotals;
}) {
  const known = new Set(trials.map(trial => trial.id));
  const groups = trials.map(trial => ({
    key: trial.id,
    label: formatTrialOptionLabel({
      name: trial.name ?? '',
      trial_number: trial.trialNumber,
      date: trial.date,
    }),
    lines: lines.filter(line => line.entry.trialId === trial.id),
  }));
  const rest = lines.filter(line => !known.has(line.entry.trialId ?? ''));
  if (rest.length > 0) groups.push({ key: 'none', label: 'Trial not recorded', lines: rest });
  const rows = [
    ...groups.map(group => ({ key: group.key, label: group.label, fees: sumFees(group.lines) })),
    { key: 'total', label: 'Total', fees: total },
  ];
  return (
    <div className="catalog-exhibitor-group">
      <div className="catalog-exhibitor-header">Fees by trial</div>
      <table className="report-table">
        <thead>
          <tr>
            <th>Trial</th>
            <th>Entries</th>
            <th>Gross Fees</th>
            <th>Discounts</th>
            <th>Free entries</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ key, label, fees }) => (
            <tr key={key}>
              <td>{label}</td>
              <td>{fees.count}</td>
              <td>{formatFee(fees.gross)}</td>
              <td>{formatFee(fees.discount)}</td>
              <td>{formatFee(fees.waived)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
