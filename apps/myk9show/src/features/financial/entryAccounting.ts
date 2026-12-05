// Cent-based accounting projection for every financially active entry
// (unified-financial-dashboard, MYK9-54, task 2.1).
//
// It includes EVERY financially active entry: paid-then-withdrawn, refunded, waived, cash, and
// check records all keep their per-entry money facts. It is NOT the printable Financial Report:
// since MYK9-2710 that report reads money per entry form (`financial_report_forms`), so nothing
// here claims to match its totals (Codex 4869 r2).
//
// DRY / single source of truth: the per-line money math is NOT re-derived here. Each line
// delegates to `buildFinancialReportLine` and then converts to integer cents.
//
// Pure TypeScript only: no React, no hooks, no I/O. Money is integer cents.
import type { ReportEntry } from '@/lib/reports/types';
import {
  buildFinancialReportLine,
  buildFinancialReportLines,
  isEntryIncludedInFinancialReport,
  type FinancialReportLine,
} from '@/components/reports/financialReportTotals';

const CENTS_PER_DOLLAR = 100;

/** Convert a dollar amount (the printable report's unit) to integer cents. */
export function dollarsToCents(dollars: number): number {
  if (!Number.isFinite(dollars)) return 0;
  return Math.round(dollars * CENTS_PER_DOLLAR);
}

/** One financially active entry projected into integer cents. */
export interface EntryAccountingLine {
  entryId: string;
  paymentLabel: string;
  grossCents: number;
  discountCents: number;
  netFeeCents: number;
  collectedCents: number;
  refundedCents: number;
  outstandingCents: number;
  waivedCents: number;
  netRetainedCents: number;
  /** False for a pulled, withdrawn or not-accepted entry: it adds nothing to the
   *  report's entry count even when its money is printed. */
  countsAsEntry: boolean;
}

/** Cent-based totals across a set of accounting lines. */
export interface EntryAccountingTotals {
  entryCount: number;
  grossCents: number;
  discountCents: number;
  waivedCents: number;
  collectedCents: number;
  refundedCents: number;
  outstandingCents: number;
  netRetainedCents: number;
}

export interface EntryAccountingProjection {
  lines: EntryAccountingLine[];
  /** Totals across EVERY financially active entry (no lifecycle exclusion). */
  totals: EntryAccountingTotals;
}

/** Project one entry into a cent-based accounting line, delegating the money
 *  rules to `buildFinancialReportLine`. */
export function buildEntryAccountingLine(
  entry: ReportEntry,
  // MYK9-639: where this run's money is recorded. Defaults to the entry, which
  // is the answer for everything that was never moved up.
  moneyRoot: ReportEntry = entry
): EntryAccountingLine {
  return toAccountingLine(buildFinancialReportLine(entry, moneyRoot));
}

function toAccountingLine(line: FinancialReportLine): EntryAccountingLine {
  const entry = line.entry;
  return {
    entryId: entry.id,
    paymentLabel: line.paymentLabel,
    grossCents: dollarsToCents(line.gross),
    discountCents: dollarsToCents(line.discount),
    netFeeCents: dollarsToCents(line.netFee),
    collectedCents: dollarsToCents(line.collected),
    refundedCents: dollarsToCents(line.refunded),
    outstandingCents: dollarsToCents(line.outstanding),
    waivedCents: dollarsToCents(line.waived),
    netRetainedCents: dollarsToCents(line.netRetained),
    countsAsEntry: isEntryIncludedInFinancialReport(entry),
  };
}

function emptyTotals(): EntryAccountingTotals {
  return {
    entryCount: 0,
    grossCents: 0,
    discountCents: 0,
    waivedCents: 0,
    collectedCents: 0,
    refundedCents: 0,
    outstandingCents: 0,
    netRetainedCents: 0,
  };
}

/** Sum accounting lines into cent-based totals. */
export function sumEntryAccountingLines(lines: EntryAccountingLine[]): EntryAccountingTotals {
  const totals = emptyTotals();
  for (const line of lines) {
    totals.entryCount += 1;
    totals.grossCents += line.grossCents;
    totals.discountCents += line.discountCents;
    totals.waivedCents += line.waivedCents;
    totals.collectedCents += line.collectedCents;
    totals.refundedCents += line.refundedCents;
    totals.outstandingCents += line.outstandingCents;
    totals.netRetainedCents += line.netRetainedCents;
  }
  return totals;
}

/**
 * Build the full cent-based accounting projection.
 *
 * `totals` covers every financially active entry.
 */
export function calculateEntryAccounting(entries: ReportEntry[]): EntryAccountingProjection {
  // MYK9-639: one line per RUN, dollars from the root, so a move-up pair is
  // never counted twice. `totals.entryCount` counts every line, including
  // withdrawn and pulled ones the report's entry count leaves out.
  // MYK9-2708: the same lines the report builds, before it filters them.
  const lines = buildFinancialReportLines(entries).lines.map(toAccountingLine);
  const totals = sumEntryAccountingLines(lines);
  return { lines, totals };
}
