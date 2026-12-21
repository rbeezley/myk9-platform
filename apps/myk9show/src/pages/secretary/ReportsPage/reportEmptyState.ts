/**
 * MYK9-3317: when a report has nothing to print. The preview already says "No entries found for
 * this selection" for these; Print used to stay on and fire a confusing toast. This is the one
 * answer both the preview's notice and the disabled Print button read, so they cannot disagree.
 *
 * Only a report whose output IS its entries can be empty. A report that says something without
 * entries (`rendersWithoutEntries`: class-driven tables, a flyer, a schedule, a blank steward
 * form, the financial report) always prints, and a download-only form has its own notice.
 * Each report decides which rows count with its own row predicate (`REPORT_ROW_PREDICATES`),
 * the one its builder lists with, so a withdrawn dog keeps Print on where the report prints it.
 */
import { reportRowPredicate, type ReportRowPredicate } from '@/lib/reports/reportEntryPredicates';
import type { ReportDbEntry, ReportDefinition, ReportEntry } from '@/lib/reports/types';
import type { DbClass, DbEntry, DbTrial } from '@/types/database-mappings';

import { mapReportEntries } from './reportDataMapping';
import { buildPages, selectionHasEntries } from './reportPreviewPages';
import { FOREIGN_REPORT_NOTICE_ID } from './reportScopedRegistries';
import { getReportRenderingMode } from './reportRenderingMode';

/** The preview's empty notice; the disabled Print button points at it. */
export const EMPTY_REPORT_NOTICE_ID = 'empty-report-notice';

/** Reports with their own panel that never reaches the preview's empty check. */
const OWN_PANEL_REPORT_IDS: ReadonlySet<string> = new Set(['armband-labels', 'result-labels']);

/**
 * Why a report has nothing to print: no dog entered, every dog is one the report leaves off, or
 * the Dog filter's dog has no entry in the selection at all.
 */
export type NothingToPrintReason = 'no-entries' | 'all-set-aside' | 'dog-not-in-selection';

/** The entries that satisfy `predicate`, mapped once per entries array (the page calls this each render). */
const mappedRows = new WeakMap<object, ReportEntry[]>();

function entriesPassing(entries: DbEntry[], predicate: ReportRowPredicate): DbEntry[] {
  let rows = mappedRows.get(entries);
  if (!rows) {
    rows = mapReportEntries(entries as ReportDbEntry[]);
    mappedRows.set(entries, rows);
  }
  const mapped = rows;
  return entries.filter((_, index) => predicate(mapped[index]!));
}

function narrowToDog(entries: DbEntry[], dogId: string): DbEntry[] {
  return entries.filter(entry => entry.dog_id === dogId);
}

/**
 * Null when the report has something to print (or is still loading). Otherwise why not: `no-entries`
 * when the selection holds no entry at all, `all-set-aside` when it holds some but every one is a
 * row this report leaves off (withdrawn, pulled, moved), judged by the report's own row predicate,
 * `dog-not-in-selection` when the Dog filter names a dog with no entry in the selection.
 */
export function reportNothingToPrintReason(input: {
  report: ReportDefinition | undefined;
  /** False while any data is still loading or unavailable: that is not "empty". */
  dataReady: boolean;
  trialId: string;
  classId: string;
  trials: DbTrial[] | null | undefined;
  classes: DbClass[] | null | undefined;
  entries: DbEntry[] | null | undefined;
  /** The Dog filter's pick ('all' or absent = every dog); only a report with a Dog filter honors it. */
  dogId?: string;
}): NothingToPrintReason | null {
  const { report, dataReady, trialId, classId, trials, classes, dogId } = input;
  if (!dataReady) return null;
  if (
    report &&
    (report.pdfOnly || report.rendersWithoutEntries || OWN_PANEL_REPORT_IDS.has(report.id))
  ) {
    return null;
  }
  const renderingMode = report ? getReportRenderingMode(report) : 'class';
  // A per-trial report on a show with no trials has its own notice (NoTrialsNotice).
  if (renderingMode === 'trial' && (trials ?? []).length === 0) return null;
  const entries = input.entries;
  const hasEntriesIn = (rows: DbEntry[] | null | undefined): boolean =>
    selectionHasEntries({
      renderingMode,
      report,
      trialId,
      classId,
      trials,
      classes,
      entries: rows,
      pages: renderingMode === 'class' ? buildPages(trialId, classId, trials, classes, rows) : [],
    });
  if (!hasEntriesIn(entries)) return 'no-entries';
  const predicate = report ? reportRowPredicate(report.id) : undefined;
  if (!predicate || !entries) return null;
  // A specific dog on a report with a Dog filter: judge only that dog's rows.
  const scoped =
    report?.supportsDogFilter && dogId && dogId !== 'all' ? narrowToDog(entries, dogId) : entries;
  if (scoped !== entries && !hasEntriesIn(scoped)) return 'dog-not-in-selection';
  return hasEntriesIn(entriesPassing(scoped, predicate)) ? null : 'all-set-aside';
}

export function reportHasNothingToPrint(input: Parameters<typeof reportNothingToPrintReason>[0]) {
  return reportNothingToPrintReason(input) !== null;
}

/**
 * The notice the preview actually renders when Print is off, so the button's `aria-describedby`
 * names an element in the DOM. The preview checks foreign-registry first, then no trials (both
 * render the foreign notice's id), then the empty selection.
 */
export function printDisabledNoticeId(
  isForeignReport: boolean,
  hasNoTrialsToPrint: boolean,
  hasNothingToPrint: boolean
): string | undefined {
  if (isForeignReport || hasNoTrialsToPrint) return FOREIGN_REPORT_NOTICE_ID;
  return hasNothingToPrint ? EMPTY_REPORT_NOTICE_ID : undefined;
}

/** A per-trial report on a show with no trials: the preview shows NoTrialsNotice, not a page. */
export function reportHasNoTrials(
  report: ReportDefinition | undefined,
  trials: readonly unknown[] | null | undefined
): boolean {
  return (
    report != null && getReportRenderingMode(report) === 'trial' && (trials ?? []).length === 0
  );
}
