import { formatTrialLabel } from '@myk9/core';
import type { PacketArmband } from '@/features/emergency-trial-packet/armband';
import type { ReportEntry } from '@/lib/reports/types';
import { sortByPlacement, sortByArmband, formatReportTime } from '@/lib/reports/reportUtils';
import { savedTimeText } from '@/lib/reports/savedTime';
import { isListedOnReport, reportEntryOutcome } from '@/lib/reports/akcReportAccounting';

// Placements at/above this sentinel are status codes (NQ/Absent/Excused), not
// real placements, so they must not print as a "Place: 9996" on a label.
const NQ_SENTINEL = 9000;

export interface ResultLabelItem {
  id: string;
  /** Armband LABEL as issued; see `armband.ts` (MYK9-243). */
  armband: PacketArmband;
  callName: string;
  handler: string;
  clubName?: string;
  showName: string;
  /** e.g. "Trial 1 — Container Novice A" */
  trialClassLine: string;
  /** Real placement as a string, or null when not placed / not scored. */
  placement: string | null;
  /** Formatted search time (e.g. "0:47"), or "" when none. */
  timeStr: string;
  faults: number | null;
  /** Whether the entry has any printable result (place/time/faults). */
  hasResults: boolean;
}

export interface ResultLabelContext {
  showName: string;
  clubName?: string;
  /** Fallbacks used when an entry doesn't carry its own class/trial context. */
  trialName?: string;
  trialNumber?: string;
  classElement?: string;
  classLevel?: string;
  classSection?: string;
}

function formatPlacement(entry: ReportEntry): string | null {
  if (!entry.isScored || entry.finalPlacement == null || entry.finalPlacement >= NQ_SENTINEL) {
    return null;
  }
  return String(entry.finalPlacement);
}

/**
 * A label goes to a dog the Results Sheet lists (`isListedOnReport`, so an entry nobody accepted
 * gets none, MYK9-3737) and that ran: a withdrawn, scratched or pulled dog gets none either
 * (MYK9-2822), although the sheet lists it because AKC accounts for it. Dogs that ran without a
 * placement (NQ, absent result, excused) still get one.
 */
export function entryGetsResultLabel(entry: Parameters<typeof isListedOnReport>[0]): boolean {
  if (entry.checkInStatus?.trim().toLowerCase() === 'pulled') return false;
  return isListedOnReport(entry) && reportEntryOutcome(entry) !== 'withdrawn';
}

/**
 * Map entries to fixed-shape label items for the result-label sheet, leaving out the entries
 * `entryGetsResultLabel` refuses.
 * Per-entry class/trial context is preferred (works for all-scope printing);
 * the context fallbacks cover single-class scope where entries omit it.
 */
export function prepareResultLabelItems(
  entries: ReportEntry[],
  sortOrder: string,
  ctx: ResultLabelContext
): ResultLabelItem[] {
  const labelled = entries.filter(entryGetsResultLabel);
  const sorted = sortOrder === 'armband' ? sortByArmband(labelled) : sortByPlacement(labelled);

  return sorted.map(entry => {
    const placement = formatPlacement(entry);
    const timeStr = savedTimeText(entry.searchTimeSeconds, formatReportTime);

    // Use the entry's own class context as a UNIT when it carries one, so an
    // entry whose class genuinely has no section doesn't inherit the fallback
    // context's section. Only entries with no class context at all use ctx.
    const hasEntryClass = !!(entry.classElement || entry.classLevel || entry.classSection);
    const element = hasEntryClass ? (entry.classElement ?? '') : (ctx.classElement ?? '');
    const level = hasEntryClass ? (entry.classLevel ?? '') : (ctx.classLevel ?? '');
    const section = hasEntryClass ? (entry.classSection ?? '') : (ctx.classSection ?? '');
    const hasEntryTrial = !!(entry.trialName || entry.trialNumber);
    const trial = hasEntryTrial
      ? { name: entry.trialName, trialNumber: entry.trialNumber }
      : { name: ctx.trialName, trialNumber: ctx.trialNumber };

    const classLine = [element, level, section].filter(Boolean).join(' ');
    const trialClassLine = [
      trial.name || trial.trialNumber ? formatTrialLabel(trial) : null,
      classLine,
    ]
      .filter(Boolean)
      .join(' — ');

    const hasResults =
      entry.isScored &&
      (placement !== null || entry.searchTimeSeconds != null || entry.totalFaults !== null);

    return {
      id: entry.id,
      armband: entry.armband,
      callName: entry.callName,
      handler: entry.handler,
      ...(ctx.clubName ? { clubName: ctx.clubName } : {}),
      showName: ctx.showName,
      trialClassLine,
      placement,
      timeStr,
      faults: entry.totalFaults,
      hasResults,
    };
  });
}
