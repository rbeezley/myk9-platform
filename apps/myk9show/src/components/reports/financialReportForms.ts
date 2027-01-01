import {
  formMoneyFooter,
  indexFormMoneyByEntry,
  type FormMoneyFooter,
  type FormMoneyRow,
} from '@/features/financial/formMoney';
import {
  isEntryIncludedInFinancialReport,
  isLineOnFinancialReport,
  type FinancialReportLine,
} from './financialReportTotals';
import { isExpiredWaitlistOfferEntry } from '@/services/entryDisplay/entryDisplaySelectors';
import { formatFinancialLineClass, PAYER_NAME_UNAVAILABLE } from './financialReportSections';
import { classRefundLabel } from '@/features/payments/classRefundAttribution';
import { PaymentStatus } from '@/types/show-registration-types';
import { formatTrialLabel } from '@myk9/core';

/** Heading for entries this device holds that the money read does not list yet. */
export const NOT_ON_SERVER_YET = 'Entries not sent to myK9Show yet';

/**
 * Heading for entries with no entry form (old desk late entries, and card entries whose form
 * was not made): the read includes none of their money, desk or card.
 */
export const NO_ENTRY_FORM = 'Entries with no entry form (money not included)';
/** The key of the NO_ENTRY_FORM section. */
export const NO_ENTRY_FORM_SECTION = 'no-entry-form';

/**
 * Heading for the read's one row with no form: Stripe refunds on a payment link covering
 * several forms that no entry's refund records, so whose they are is not known.
 */
export const STRIPE_REFUNDS_UNMATCHED = 'Stripe refunds not matched to an entry form';

export interface FinancialReportFormSection {
  key: string;
  payer: string;
  confirmationNumber: string | null;
  lines: FinancialReportLine[];
  /** The form's money. Null for entries the money read does not list. */
  row: FormMoneyRow | null;
  footer: FormMoneyFooter | null;
  /** MYK9-2828: "Refund: Bravo, Container Novice A", one per class a desk refund named. */
  classRefunds: string[];
}

/**
 * MYK9-2828: which class each one-class desk refund on a form was for, by plan rule 3: the
 * ledger names the entry (`for_entry_id`) and the entry itself is still refunded, so "Payment
 * Due", which reopens it, clears the label. The trial is named only when the form's lines span
 * more than one trial.
 */
export function formClassRefundLabels(
  lines: readonly FinancialReportLine[],
  classRefundEntryIds: ReadonlySet<string>
): string[] {
  const multiTrial = new Set(lines.map(line => line.entry.trialId ?? '')).size > 1;
  return lines
    .filter(
      line =>
        classRefundEntryIds.has(line.entry.id) &&
        line.entry.paymentStatus === PaymentStatus.REFUNDED
    )
    .map(line =>
      classRefundLabel(
        line.entry.callName,
        formatFinancialLineClass(line.entry),
        multiTrial
          ? formatTrialLabel({ name: line.entry.trialName, trialNumber: line.entry.trialNumber })
          : undefined
      )
    );
}

/**
 * MYK9-3819: the formless entries that are wait-list offers which ran out with no money of their
 * own. They are not entries and nothing is owed on them, so the report neither lists them under
 * NO_ENTRY_FORM nor counts them as entries whose money is left out. One that holds money (a late
 * card payment) still prints there.
 */
export function moneylessRunOutOfferIds(lines: readonly FinancialReportLine[]): Set<string> {
  return new Set(
    lines
      .filter(
        line =>
          isExpiredWaitlistOfferEntry(line.entry.entryStatus) && !isLineOnFinancialReport(line)
      )
      .map(line => line.entry.id)
  );
}

function holdsMoney(row: FormMoneyRow): boolean {
  return (
    row.deskPaidCents !== 0 ||
    row.deskRefundedCents !== 0 ||
    row.cardCollectedCents !== 0 ||
    row.cardRefundedCents !== 0 ||
    row.cardOrderRefundedCents !== 0 ||
    row.clubRefundedCents !== 0 ||
    row.outstandingCents !== 0 ||
    row.markedPaidOnline
  );
}

/**
 * MYK9-2710 (owner decisions 1 and 3): one section per entry form, headed by the form's person,
 * with its money in a footer. A dog's line lists the run and its fee; the money is the form's.
 *
 * A line prints when the dog is still entered, or when a pulled, withdrawn or not-accepted dog
 * sits on a form that holds money (its fee may be what was kept or refunded). The superseded
 * half of a move-up never prints; its live descendant does. A form that holds money with no
 * line in scope still prints, so the footers always sum to the summary.
 */
export function buildFinancialReportFormSections(
  lines: readonly FinancialReportLine[],
  rows: readonly FormMoneyRow[],
  formlessEntryIds: readonly string[] = [],
  classRefundEntryIds: readonly string[] = []
): FinancialReportFormSection[] {
  const runOutOffers = moneylessRunOutOfferIds(lines);
  const formless = new Set(formlessEntryIds.filter(id => !runOutOffers.has(id)));
  const classRefunded = new Set(classRefundEntryIds);
  const byEntry = indexFormMoneyByEntry([...rows]);
  const linesByRow = new Map<FormMoneyRow, FinancialReportLine[]>();
  const unlisted: FinancialReportLine[] = [];
  const noForm: FinancialReportLine[] = [];

  for (const line of lines) {
    if (line.entry.entryStatus?.trim().toLowerCase() === 'moved') continue;
    const row = byEntry.get(line.entry.id) ?? null;
    const counts = isEntryIncludedInFinancialReport(line.entry);
    if (!row) {
      if (formless.has(line.entry.id)) noForm.push(line);
      else if (counts) unlisted.push(line);
      continue;
    }
    if (!counts && !holdsMoney(row)) continue;
    const list = linesByRow.get(row) ?? [];
    list.push(line);
    linesByRow.set(row, list);
  }

  const sections: FinancialReportFormSection[] = [];
  for (const row of rows) {
    const rowLines = linesByRow.get(row) ?? [];
    if (rowLines.length === 0 && !holdsMoney(row)) continue;
    sections.push({
      key: row.formId ?? 'stripe-unmatched',
      payer:
        row.formId == null ? STRIPE_REFUNDS_UNMATCHED : (row.payerName ?? PAYER_NAME_UNAVAILABLE),
      confirmationNumber: row.confirmationNumber,
      lines: rowLines,
      row,
      footer: formMoneyFooter(row),
      classRefunds: formClassRefundLabels(rowLines, classRefunded),
    });
  }
  if (noForm.length > 0) {
    sections.push({
      key: NO_ENTRY_FORM_SECTION,
      payer: NO_ENTRY_FORM,
      confirmationNumber: null,
      lines: noForm,
      row: null,
      footer: null,
      classRefunds: [],
    });
  }
  if (unlisted.length > 0) {
    sections.push({
      key: 'not-on-server',
      payer: NOT_ON_SERVER_YET,
      confirmationNumber: null,
      lines: unlisted,
      row: null,
      footer: null,
      classRefunds: [],
    });
  }
  return sections;
}
