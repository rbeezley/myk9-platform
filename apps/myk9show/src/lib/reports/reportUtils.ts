import {
  armbandSortKey,
  compareArmbands,
  normalizePacketArmband,
} from '@/features/emergency-trial-packet/armband';
import { splitSecondsToCentis } from '@/lib/format/searchTime';
import { reportEntryOutcome } from './akcReportAccounting';
import type { ReportEntry } from './types';

/**
 * Report utility functions for myK9Show report generation.
 * Ported from myK9Q's reportUtils, adapted for the ReportEntry type.
 */

export function formatReportDate(dateStr: string): string {
  const [year, month, day] = dateStr.split('-').map(Number);
  return `${month}/${day}/${year}`;
}

export function formatReportTime(time: string | number | null | undefined): string {
  if (time == null || time === '') return '';

  const timeInSeconds = typeof time === 'string' ? parseFloat(time) : time;

  if (isNaN(timeInSeconds)) return '';

  const { minutes, seconds, centis } = splitSecondsToCentis(timeInSeconds);

  return `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}.${centis.toString().padStart(2, '0')}`;
}

export function formatTimeLimit(seconds: number | null | undefined): string {
  if (seconds == null) return '';

  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return secs > 0 ? `${mins}:${String(secs).padStart(2, '0')}` : `${mins} min`;
}

export function sortByRunOrder(entries: ReportEntry[]): ReportEntry[] {
  // An entry with no run order falls back to its armband's sort key, and one
  // with neither sorts LAST rather than leading (MYK9-243).
  return [...entries].sort((a, b) => {
    const aOrder = a.runOrder ?? armbandSortKey(a.armband) ?? Number.MAX_SAFE_INTEGER;
    const bOrder = b.runOrder ?? armbandSortKey(b.armband) ?? Number.MAX_SAFE_INTEGER;
    return aOrder - bOrder || compareArmbands(a.armband, b.armband);
  });
}

export function sortByArmband(entries: ReportEntry[]): ReportEntry[] {
  return [...entries].sort((a, b) => compareArmbands(a.armband, b.armband));
}

/** A real rank: 1..8999. 9995+ are status sentinels (see getPlacementText), never a rank. */
export function placementRank(placement: number | null | undefined): number | null {
  return placement != null && placement > 0 && placement < 9000 ? placement : null;
}

/**
 * Placed entries first, by placement; every other entry (ABS, EX, NQ, pending) after, by armband.
 * Same rule as the on-screen Results rows (`placementSort` in buildResultsClassRows): the server
 * numbers only qualified entries and leaves every other row's placement NULL, so "has a real
 * placement" is the discriminator, not the free-text result_status (MYK9-1234).
 */
export function sortByPlacement(entries: ReportEntry[]): ReportEntry[] {
  return [...entries].sort((a, b) => {
    const aRank = placementRank(a.finalPlacement);
    const bRank = placementRank(b.finalPlacement);
    if (aRank !== null && bRank !== null && aRank !== bRank) return aRank - bRank;
    if ((aRank === null) !== (bRank === null)) return aRank === null ? 1 : -1;
    return compareArmbands(a.armband, b.armband);
  });
}

export function getPlacementText(entry: ReportEntry): string {
  const placement = entry.finalPlacement;

  if (!placement) return '';

  if (placement < 9000) {
    return placement.toString();
  }

  // 9995+ are special placement codes from the database scoring function
  if (placement === 9995) return 'EXC';
  if (placement === 9996) return 'NQ';
  if (placement === 9997) return 'ABS';
  if (placement === 9998) return 'EX';
  if (placement === 9999) return 'WD';
  if (placement === 10000) return 'DQ';
  if (placement === 10001) return 'COMP';

  return '';
}

export function getResultStatusText(entry: ReportEntry): string {
  const resultText = entry.resultText?.toLowerCase();

  if (!resultText) return '';

  if (resultText === 'q' || resultText === 'qualified') return 'Qualified';
  if (resultText === 'nq') return 'NQ';
  if (resultText === 'absent') return 'Absent';
  if (resultText === 'excused') return 'Excused';
  if (resultText === 'disqualified') return 'Disqualified';
  if (resultText === 'withdrawn') return 'Withdrawn';

  return entry.resultText || '';
}

/**
 * Result text for a report row, following the AKC XML's classification so a
 * withdrawn or pulled dog reads 'Withdrawn' and an absent one 'Absent' however
 * the lifecycle column and `result_status` happen to disagree (MYK9-2719).
 */
export function getOutcomeStatusText(entry: ReportEntry): string {
  const outcome = reportEntryOutcome(entry);
  if (outcome === 'withdrawn') return 'Withdrawn';
  if (outcome === 'absent') return 'Absent';
  return getResultStatusText(entry);
}

export function isQualified(entry: ReportEntry): boolean {
  const resultText = entry.resultText?.toLowerCase();
  return resultText === 'q' || resultText === 'qualified';
}

export function countQualified(entries: ReportEntry[]): number {
  return entries.filter(isQualified).length;
}

/** Build the organization title for report headers */
export function buildReportOrgTitle(
  organization?: string,
  activityType?: string,
  element?: string
): string {
  if (organization && activityType) return `${organization} ${activityType}`;
  if (organization) return `${organization} ${element ?? ''}`;
  return getOrgTitle(element);
}

/** Check if a section value is displayable (not null, empty, or '-') */
export function isValidSection(section?: string | null): boolean {
  return section != null && section !== '-' && section.trim() !== '';
}

export function getOrgTitle(element?: string): string {
  if (!element) return '';

  const elementLower = element.toLowerCase();

  if (elementLower.includes('scent') || elementLower.includes('nose')) {
    return 'AKC Scent Work';
  }
  if (elementLower.includes('rally')) {
    return 'UKC Rally';
  }
  if (elementLower.includes('obedience')) {
    return 'UKC Obedience';
  }
  if (elementLower.includes('agility')) {
    return 'UKC Agility';
  }
  if (elementLower.includes('fastcat')) {
    return 'AKC FastCAT';
  }

  return 'Dog Sport';
}

/**
 * Printed when an entry carries no handler name.
 *
 * A blank cell on a gate sheet is ambiguous — the steward cannot tell "no
 * handler recorded" from "column is broken", which is exactly how MYK9-119
 * went unnoticed. Matches the wording `useCheckInReport` already prints.
 */
export const UNKNOWN_HANDLER = 'Unknown';

/**
 * Resolve the handler name for printed paperwork.
 *
 * Reads `entries.handler`, the denormalised name the replication layer carries
 * on the row itself — the same source `useCheckInReportReplication` uses. It is
 * deliberately NOT the dog's owner: the owner embed is absent offline (which is
 * what left the column blank), and an owner is not necessarily the handler, so
 * falling back to one would print a confidently wrong name on the sheet a gate
 * steward uses to confirm who presented the dog.
 */
export function resolveReportHandlerName(handler: unknown): string {
  const name = typeof handler === 'string' ? handler.trim() : '';
  return name === '' ? UNKNOWN_HANDLER : name;
}

/**
 * MYK9-570: the handler's name as the catalog prints it, with a junior mark.
 *
 * "Jr." is the mark because that is what a catalog reader is looking for. The
 * registry-issued number does NOT appear here: the catalog has no column for it
 * and appending a seven-digit number to every junior's name would crowd the one
 * line a steward reads at the gate. The number prints on the registry entry
 * form, which has a field for it.
 *
 * Known limitation: "Jr." is also the generational name suffix, so a catalog
 * reader cannot tell "John Smith Jr. (junior handler)" from "John Smith Jr.
 * (the son)". Recorded on MYK9-570; a distinct mark or its own column is the
 * fix, and both are layout decisions for the owner rather than code ones.
 *
 * Only a derived `handlerIsJunior === true` adds the mark. Every flavour of
 * unknown — no date of birth, no hydration, an ASCA trial whose rulebook states
 * no upper age bound — prints the plain name.
 */
export function formatReportHandlerName(entry: {
  handler: string;
  handlerIsJunior?: boolean | undefined;
}): string {
  return entry.handlerIsJunior ? `${entry.handler} Jr.` : entry.handler;
}

export function sortByHandler(entries: ReportEntry[]): ReportEntry[] {
  return [...entries].sort((a, b) => a.handler.localeCompare(b.handler));
}

export function sortByBreed(entries: ReportEntry[]): ReportEntry[] {
  return [...entries].sort((a, b) => a.breed.localeCompare(b.breed));
}

export function mapDbEntryToReportEntry(
  dbEntry: {
    id: string;
    armband: string | number | null;
    run_order: number | null;
    check_in_status: string | null;
    section: string | null;
    is_scored: boolean | null;
    result_status: string | null;
    search_time_seconds: number | null;
    element_time_seconds?: number | null | undefined;
    total_faults: number | null;
    final_placement: number | null;
  },
  dogName: string,
  breed: string,
  handler: string,
  registrationNumber: string | null
): ReportEntry {
  return {
    id: dbEntry.id,
    armband: normalizePacketArmband(dbEntry.armband),
    runOrder: dbEntry.run_order,
    callName: dogName,
    breed,
    handler,
    registrationNumber,
    checkInStatus: dbEntry.check_in_status,
    section: dbEntry.section,
    isScored: dbEntry.is_scored ?? false,
    resultText: dbEntry.result_status,
    searchTimeSeconds: dbEntry.search_time_seconds,
    ...(dbEntry.element_time_seconds != null
      ? { elementTimeSeconds: dbEntry.element_time_seconds }
      : {}),
    totalFaults: dbEntry.total_faults,
    finalPlacement: dbEntry.final_placement,
  };
}
