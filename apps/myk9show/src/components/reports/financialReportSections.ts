import { buildFullClassLabel, buildTrialDisambiguators } from '@/features/_shared/classLabel';
import type { ReportEntry } from '@/lib/reports/types';
import type { FinancialReportLine } from './financialReportTotals';

/** Printed when the payer's id is known but their name could not be read. */
export const PAYER_NAME_UNAVAILABLE = 'Payer name not available';
/** Printed for lines whose entry form did not load, one section per form. */
export const PAYER_NOT_LOADED = 'Payer not loaded';

export interface FinancialReportSection {
  /** The payer's id (or `registration:<id>`), or `name:<name>` when the line carries none. */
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
 * A payer whose name is unknown keeps its id as the key and a neutral label,
 * never a handler's name.
 */
export function groupFinancialLinesByPayer(
  lines: readonly FinancialReportLine[]
): FinancialReportSection[] {
  const sections = new Map<string, FinancialReportSection>();
  for (const line of lines) {
    const unnamed = line.payerId?.startsWith('registration:')
      ? PAYER_NOT_LOADED
      : PAYER_NAME_UNAVAILABLE;
    const payer = line.payerName || (line.payerId ? unnamed : line.entry.handler || 'Unknown');
    const key = line.payerId ?? `name:${payer}`;
    const section = sections.get(key) ?? { key, payer, lines: [], netRetained: 0 };
    section.lines.push(line);
    section.netRetained += line.netRetained;
    sections.set(key, section);
  }
  return [...sections.values()];
}

type ClassDisambiguator = (cls: {
  name?: string | undefined;
  element?: string | undefined;
  level?: string | undefined;
  section?: string | undefined;
}) => string;

/**
 * One class-label function for the report: "Interior Novice B", with the
 * stored name's extra words only where two classes of one trial would
 * otherwise read the same, and the stored name when element and level are
 * missing.
 */
export function buildFinancialLineClassLabeler(
  lines: readonly FinancialReportLine[]
): (entry: ReportEntry) => string {
  const identities = new Map<
    string,
    {
      trialId: string;
      name: string | undefined;
      element: string | undefined;
      level: string | undefined;
      section: string | undefined;
    }
  >();
  for (const { entry } of lines) {
    if (!entry.classId) continue;
    identities.set(entry.classId, {
      trialId: entry.trialId ?? '',
      name: entry.className,
      element: entry.classElement,
      level: entry.classLevel,
      section: entry.classSection,
    });
  }
  const all = [...identities.values()];
  const byTrial = buildTrialDisambiguators(all, new Set(all.map(cls => cls.trialId)));

  return entry => {
    const disambiguate: ClassDisambiguator | undefined = byTrial.get(entry.trialId ?? '');
    const extra = disambiguate
      ? disambiguate({
          name: entry.className,
          element: entry.classElement,
          level: entry.classLevel,
          section: entry.classSection,
        })
      : '';
    const label = buildFullClassLabel(
      { element: entry.classElement, level: entry.classLevel, section: entry.classSection },
      extra,
      entry.className
    );
    return !entry.classElement && !entry.classLevel && !entry.className ? 'Not set' : label;
  };
}
