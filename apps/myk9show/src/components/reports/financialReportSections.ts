import { buildFullClassLabel, classNameMatchesFields } from '@/features/_shared/classLabel';
import type { ReportEntry } from '@/lib/reports/types';
import type { FinancialReportLine } from './financialReportTotals';

/** Printed when the payer's id is known (or absent) but no person name was read. */
export const PAYER_NAME_UNAVAILABLE = 'Payer name not available';
/** Printed for lines whose entry form did not load, one section per form. */
export const PAYER_NOT_LOADED = 'Payer not loaded';

export interface FinancialReportSection {
  /** The payer's id (or `registration:<id>`), or `unknown` when the line carries none. */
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
 * The heading is the first verified person name on any line of the section,
 * whatever the line order; with none it is a neutral label, never a handler's
 * free text.
 */
export function groupFinancialLinesByPayer(
  lines: readonly FinancialReportLine[]
): FinancialReportSection[] {
  const sections = new Map<string, FinancialReportSection>();
  const named = new Set<string>();
  for (const line of lines) {
    const key = line.payerId ?? 'unknown';
    const placeholder = key.startsWith('registration:') ? PAYER_NOT_LOADED : PAYER_NAME_UNAVAILABLE;
    const section = sections.get(key) ?? {
      key,
      payer: placeholder,
      lines: [],
      netRetained: 0,
    };
    if (line.payerName && !named.has(key)) {
      section.payer = line.payerName;
      named.add(key);
    }
    section.lines.push(line);
    section.netRetained += line.netRetained;
    sections.set(key, section);
  }
  return [...sections.values()];
}

/**
 * "Interior Novice B": the class's stored name while it still agrees with the
 * current element, level and section (it keeps the club's wording, and a
 * suffix such as "Preliminary"); otherwise the shared label composed from
 * those fields, so two UKC sections stored as "Vehicle Novice" read A and B
 * and a name left stale by a class edit never prints. Only a class with none
 * of these prints "Not set".
 */
export function formatFinancialLineClass(entry: ReportEntry): string {
  const name = entry.className?.trim();
  const { classElement, classLevel, classSection } = entry;
  if (name && classNameMatchesFields(name, classElement, classLevel, classSection)) return name;
  if (!classElement && !classLevel) return name || 'Not set';
  return buildFullClassLabel(
    { element: classElement, level: classLevel, section: classSection },
    '',
    name
  );
}
