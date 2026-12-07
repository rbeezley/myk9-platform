import { buildFullClassLabel, classNameMatchesFields } from '@/features/_shared/classLabel';
import type { ReportEntry } from '@/lib/reports/types';

/** Printed when the payer's id is known (or absent) but no person name was read. */
export const PAYER_NAME_UNAVAILABLE = 'Payer name not available';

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
