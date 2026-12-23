import type { ReportDbEntry, ReportScope } from '@/lib/reports/types';
import {
  buildPacketClasses,
  buildPacketEntries,
  buildPacketTrials,
} from '@/pages/secretary/ReportsPage/buildPacketData';
import type { DbClass, DbTrial } from '@/types/database-mappings';
import type { ShowJudgeAssignment } from '@/types/judge-types';

import {
  buildSheetDescriptorFromPrinted,
  isPrintedSheetReportId,
} from '../../../../../../supabase/functions/_shared/paperwork/printedSheet.ts';
import type { PaperworkDescriptor } from './paperworkPrintState';

/** The rows a printed sheet (check-in sheet, scoresheet) is built from: the PDF's own source. */
export interface PrintedSheetRows {
  trials: readonly DbTrial[];
  classes: readonly DbClass[];
  entries: readonly ReportDbEntry[];
}

export { isPrintedSheetReportId };

type PrintedSheetDescriber = (
  reportId: string,
  scope: ReportScope
) => PaperworkDescriptor | null;

/** One pass over `items`; each group keeps the order they came in. */
export function groupByKey<T, K>(items: readonly T[], keyOf: (item: T) => K): Map<K, T[]> {
  const groups = new Map<K, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return groups;
}

/**
 * Builds the renderer's input from `rows` ONCE (MYK9-3452) and returns the check-in sheet and
 * scoresheet fingerprint of any scope: exactly what the renderer gets (`buildPacket*`, the same
 * functions the PDF is built with), so every surface that reads the rows the way Reports does hashes
 * the same printed text (MYK9-2103). A class scope reads only that class's rows, so describing
 * every class costs one pass over the show, not one per class. Only the class's own rows order and
 * number its sheet, and the run-order comparator is total, so the result is the whole show's.
 */
export function preparePrintedSheets(
  rows: PrintedSheetRows,
  /** `show.assignedJudges`: the printed judge's fallback. */
  assignedJudges: ReadonlyArray<ShowJudgeAssignment> | undefined
): PrintedSheetDescriber {
  const judges = assignedJudges ?? [];
  const trials = buildPacketTrials(rows.trials);
  const classes = buildPacketClasses(rows.classes, judges);
  const entries = buildPacketEntries(rows.entries, rows.trials, rows.classes, judges);
  const classesById = groupByKey(classes, classItem => classItem.id);
  const entriesByClass = groupByKey(entries, entry => entry.classId);
  return (reportId, scope) =>
    buildSheetDescriptorFromPrinted({
      reportId,
      scope,
      trials,
      ...(scope.kind === 'class'
        ? {
            classes: classesById.get(scope.classId) ?? [],
            entries: entriesByClass.get(scope.classId) ?? [],
          }
        : { classes, entries }),
    });
}

/** The check-in sheet or scoresheet fingerprint of `rows`, for one scope. */
export function buildPrintedSheetDescriptor(input: {
  reportId: string;
  scope: ReportScope;
  rows: PrintedSheetRows;
  /** `show.assignedJudges`: the printed judge's fallback. */
  assignedJudges: ReadonlyArray<ShowJudgeAssignment> | undefined;
}): PaperworkDescriptor | null {
  return preparePrintedSheets(input.rows, input.assignedJudges)(input.reportId, input.scope);
}

/** A sheet that prints nothing: no subjects. It compares against a record but is never recorded. */
export function isEmptyDescriptor(descriptor: PaperworkDescriptor): boolean {
  return Object.keys(descriptor.coverage.subjectFingerprints).length === 0;
}
