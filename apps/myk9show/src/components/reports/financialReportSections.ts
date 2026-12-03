import { buildFullClassLabel } from '@/features/_shared/classLabel';
import type { ReportEntry } from '@/lib/reports/types';
import type { FinancialReportLine } from './financialReportTotals';

export interface FinancialReportSection {
  /** The payer's id, or `name:<name>` when the entry carries no id. */
  key: string;
  payer: string;
  lines: FinancialReportLine[];
  /** What this payer paid, less refunds. */
  netRetained: number;
}

/**
 * MYK9-2723: one section per payer, the person the money sits on. A handler
 * who paid nothing has no line, so gets no section. Only the grouping differs
 * from the old handler sections; every line, and so every total, is unchanged.
 */
export function groupFinancialLinesByPayer(
  lines: readonly FinancialReportLine[]
): FinancialReportSection[] {
  const sections = new Map<string, FinancialReportSection>();
  for (const line of lines) {
    const payer = line.entry.payerName || line.entry.handler || 'Unknown';
    const key = line.entry.payerId ?? `name:${payer}`;
    const section = sections.get(key) ?? { key, payer, lines: [], netRetained: 0 };
    section.lines.push(line);
    section.netRetained += line.netRetained;
    sections.set(key, section);
  }
  return [...sections.values()];
}

/** "Interior Novice B": the class a line was entered in. */
export function formatFinancialLineClass(entry: ReportEntry): string {
  if (!entry.classElement && !entry.classLevel) return 'Not set';
  return (
    buildFullClassLabel(
      { element: entry.classElement, level: entry.classLevel, section: entry.classSection },
      '',
      undefined
    ) || 'Not set'
  );
}
