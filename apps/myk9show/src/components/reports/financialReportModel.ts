import { withdrawalReasonLabel } from '@/features/registries/withdrawalPolicy';
import type { RefundsWaiting } from '@/features/waiting-for-you/refundsToDecide';
import type { FormMoneyRead } from '@/features/financial/formMoneyRead';
import { CLUB_REFUND_LABEL, type FormMoneyRow } from '@/features/financial/formMoney';
import type { ReportEntry } from '@/lib/reports/types';
import { dispositionOf } from '@/utils/effectivePaymentStatus';
import { formatFee } from '@/utils/format';
import { mapPaymentStatus } from '@/utils/entryManagementUtils';
import { isExpiredWaitlistOfferEntry } from '@/services/entryDisplay/entryDisplaySelectors';
import { buildFinancialReportFormSections } from './financialReportForms';
import { buildFinancialReportLines, type FinancialReportLine } from './financialReportTotals';

/**
 * The Financial Report's lines and sections, shared by the printed page and its CSV so both
 * list the same dogs with the same status words (MYK9-3831).
 */
export function buildFinancialReportModel(entries: ReportEntry[], read: FormMoneyRead) {
  const { lines, attribution } = buildFinancialReportLines(entries);
  const sections = buildFinancialReportFormSections(
    lines,
    read.rows,
    read.formlessEntryIds,
    read.classRefundEntryIds
  );
  return { lines, attribution, sections, printed: sections.flatMap(section => section.lines) };
}

export interface FeeTotals {
  count: number;
  gross: number;
  discount: number;
  waived: number;
}

export function sumFees(lines: readonly FinancialReportLine[]): FeeTotals {
  const totals: FeeTotals = { count: 0, gross: 0, discount: 0, waived: 0 };
  for (const line of lines) {
    if (line.countsAsEntry) totals.count += 1;
    totals.gross += line.gross;
    totals.discount += line.discount;
    totals.waived += line.waived;
  }
  return totals;
}

/** Dollars paid for the classes whose refund is still to decide. Never a promised refund. */
export function sumRefundsWaiting(
  lines: readonly FinancialReportLine[],
  waiting: RefundsWaiting | undefined
): number {
  if (!waiting) return 0;
  const cents = lines.reduce(
    (sum, line) =>
      waiting.byEntryId.has(line.entry.id) ? sum + Math.round(line.netFee * 100) : sum,
    0
  );
  return cents / 100;
}

const REFUND_WAITING_LABEL = 'Refund waiting for a decision';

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
export function formatLineStatus(
  line: FinancialReportLine,
  row: FormMoneyRow | null,
  waiting?: RefundsWaiting
): string {
  let payment = 'Unknown';
  if (line.paymentStatus && !line.statusUnknown) {
    const disposition = lineDisposition(line, row);
    payment = disposition === FORM_OWES_LABEL ? disposition : DISPOSITION_LABELS[disposition];
  }
  // MYK9-2303: the card payment stands, so the class still reads Paid beside what the club returned.
  if (line.clubRefunded > 0) {
    payment += ` · ${CLUB_REFUND_LABEL} ${formatFee(line.clubRefunded)}`;
  }
  if (line.countsAsEntry) return payment;
  const why = isExpiredWaitlistOfferEntry(line.entry.entryStatus)
    ? EXPIRED_OFFER_LABEL
    : (NOT_COUNTED_LABELS[line.entry.entryStatus?.trim().toLowerCase() ?? ''] ?? 'Not accepted');
  const refund = line.netFee > 0 ? waiting?.byEntryId.get(line.entry.id) : undefined;
  if (!refund) return `${payment} · ${why}`;
  // MYK9-3831: a line the secretary still has to decide on says why the dog left.
  const reason = withdrawalReasonLabel(refund.reasonCode);
  return `${payment} · ${why}${reason ? `: ${reason}` : ''} · ${REFUND_WAITING_LABEL}`;
}
