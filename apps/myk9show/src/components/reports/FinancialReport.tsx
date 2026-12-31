import React from 'react';
import { getRegistrySportName } from '@/features/registries';
import { formatTrialLabel } from '@myk9/core';
import type { ReportProps } from '@/lib/reports/types';
import { formatFinancialLineClass } from './financialReportSections';
import {
  buildFinancialReportFormSections,
  moneylessRunOutOfferIds,
  NO_ENTRY_FORM_SECTION,
} from './financialReportForms';
import {
  DeskPaymentsNotInTotals,
  FormFooter,
  MethodBreakdownTable,
  MoneyNotIncluded,
  MoneyUnavailable,
} from './FinancialReportMoney';
import { formatFee } from '@/utils/format';
import { formatArmbandDisplay } from '@/utils/armbandUtils';
import { dispositionOf } from '@/utils/effectivePaymentStatus';
import { mapPaymentStatus } from '@/utils/entryManagementUtils';
import { isExpiredWaitlistOfferEntry } from '@/services/entryDisplay/entryDisplaySelectors';
import {
  buildFormMoneyMethodBreakdown,
  buildFormMoneySummary,
  type FormMoneyRow,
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
import { ReportBrand } from './ReportBrand';

export const FORM_DETAILS_NOT_LOADED =
  'Some entry forms did not load, so their dogs show an Unknown status and Free entries may be short. The money totals are not affected. Restart the app to try again.';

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
  formMoney,
  deskPaymentsOnDevice,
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

  if (formMoney?.isLoading) {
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

  const { rows, serviceFeeRefundedCents, formlessEntryIds, classRefundEntryIds } = formMoney.data;
  const { lines, attribution } = buildFinancialReportLines(entries);
  const sections = buildFinancialReportFormSections(
    lines,
    rows,
    formlessEntryIds,
    classRefundEntryIds
  );
  const printed = sections.flatMap(section => section.lines);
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

      <FinancialSummaryTable fees={fees} money={money} />

      <MethodBreakdownTable rows={buildFormMoneyMethodBreakdown(rows)} />

      {sections.map(section => (
        <div key={section.key} className="catalog-exhibitor-group">
          <div className="catalog-exhibitor-header">
            {section.payer}
            {section.confirmationNumber && ` · Confirmation number ${section.confirmationNumber}`}
          </div>
          {section.lines.length > 0 && <FeeLinesTable lines={section.lines} row={section.row} />}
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

function FeeLinesTable({ lines, row }: { lines: FinancialReportLine[]; row: FormMoneyRow | null }) {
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
            <td>{formatLineStatus(line, row)}</td>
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

/** MYK9-3819: the secretary's words for a run-out offer (MYK9-3801, owner-approved). */
const EXPIRED_OFFER_LABEL = 'Waitlist offer expired';

/**
 * Codex 4869 r2: a dog line says what happened to its fee, never how it was paid. The entry's
 * own method can disagree with the form's ledger (paid cash on a form whose entries say check);
 * the method belongs to the form footer and the breakdown, which read the ledger.
 */
const DISPOSITION_LABELS: Record<ReturnType<typeof dispositionOf>, string> = {
  paid: 'Paid',
  refunded: 'Refunded',
  waived: 'Free',
  unpaid: 'Unpaid',
};

/** MYK9-3824 (owner's wording): an open class on a form holding desk money it cannot place. */
const FORM_OWES_LABEL = 'Form owes';

/**
 * MYK9-3824: desk money is kept on the entry form, never per class. The server stamps a desk
 * class `paid` only when the form's money covered the whole form, so a class still `paid` under
 * a form a later class reopened was paid, and reads Paid. An open class on a form that holds desk
 * money reads "Form owes": a part payment re-stamps every desk class open, so which of them the
 * money paid is not known, and Unpaid could ask for money already in. Card money is placed per
 * class (`card_paid`), so card money alone leaves an open class Unpaid. "Form owes" also needs the
 * form's footer to show money owed (Codex 6223 r1): a form marked "Paid in Full: Online" holds no
 * recorded amount and the read gives it nothing outstanding, so its open class keeps Unpaid, as
 * before. Label only: the money is the form footer's.
 */
function lineDisposition(
  line: FinancialReportLine,
  row: FormMoneyRow | null
): ReturnType<typeof dispositionOf> | typeof FORM_OWES_LABEL {
  const disposition = dispositionOf(mapPaymentStatus(line.paymentStatus));
  if (disposition !== 'unpaid') return disposition;
  if (line.ownPaymentStatus && dispositionOf(mapPaymentStatus(line.ownPaymentStatus)) === 'paid') {
    return 'paid';
  }
  const formOwesWithDeskMoney =
    row !== null && row.outstandingCents > 0 && row.deskPaidCents - row.deskRefundedCents > 0;
  return formOwesWithDeskMoney ? FORM_OWES_LABEL : 'unpaid';
}

// MYK9-3731: the line carries the raw database word. Card payments are stored as plain `paid`,
// which `dispositionOf` does not know, so it is mapped first.
function formatLineStatus(line: FinancialReportLine, row: FormMoneyRow | null): string {
  let payment = 'Unknown';
  if (line.paymentStatus && !line.statusUnknown) {
    const disposition = lineDisposition(line, row);
    payment = disposition === FORM_OWES_LABEL ? disposition : DISPOSITION_LABELS[disposition];
  }
  if (line.countsAsEntry) return payment;
  const why = isExpiredWaitlistOfferEntry(line.entry.entryStatus)
    ? EXPIRED_OFFER_LABEL
    : (NOT_COUNTED_LABELS[line.entry.entryStatus?.trim().toLowerCase() ?? ''] ?? 'Not accepted');
  return `${payment} · ${why}`;
}
