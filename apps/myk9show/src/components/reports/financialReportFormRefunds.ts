// MYK9-2708: a refund given at the desk is recorded on the ENTRY FORM
// (`enrollments.refund_amount`), never on an entry. The server's cascade marks
// the form's desk-paid entries 'refunded' without an amount, so each of those
// lines reads "Partial Refund" with nothing refunded. Left alone, a withdrawn
// dog refunded at the desk would print its whole fee as kept.
//
// This hands the form's desk refund to the lines it belongs to: pulled and
// withdrawn lines first (that is what a desk refund is for), then the rest,
// never more than a line collected. Pure; no I/O.
import { PaymentStatus } from '@/types/show-registration-types';
import type { ReportEntry } from '@/lib/reports/types';
import type { FinancialReportLine } from './financialReportTotals';

function readDollars(value: number | null | undefined): number {
  if (value == null || !Number.isFinite(value)) return 0;
  return Math.max(0, Number(value));
}

function takesFormRefund(line: FinancialReportLine, root: ReportEntry): boolean {
  return (
    Boolean(root.enrollmentId) &&
    line.paymentStatus === PaymentStatus.PARTIAL_REFUND &&
    readDollars(root.refundAmount) === 0 &&
    line.collected > line.refunded
  );
}

export function applyFormDeskRefunds(
  lines: FinancialReportLine[],
  rootById: ReadonlyMap<string, ReportEntry>
): FinancialReportLine[] {
  const byForm = new Map<string, { remaining: number; indexes: number[] }>();
  lines.forEach((line, index) => {
    const root = rootById.get(line.entry.id) ?? line.entry;
    if (!takesFormRefund(line, root) || !root.enrollmentId) return;
    const form = byForm.get(root.enrollmentId) ?? {
      remaining: readDollars(root.enrollmentRefundAmount),
      indexes: [],
    };
    form.indexes.push(index);
    byForm.set(root.enrollmentId, form);
  });
  if (byForm.size === 0) return lines;

  const result = [...lines];
  for (const form of byForm.values()) {
    // Pulled and withdrawn lines first, then the form's order.
    const ordered = [...form.indexes].sort(
      (a, b) => Number(lines[a].countsAsEntry) - Number(lines[b].countsAsEntry) || a - b
    );
    for (const index of ordered) {
      if (form.remaining <= 0) break;
      const line = result[index];
      const given = Math.min(form.remaining, line.collected - line.refunded);
      form.remaining -= given;
      const refunded = line.refunded + given;
      result[index] = { ...line, refunded, netRetained: line.collected - refunded };
    }
  }
  return result;
}
