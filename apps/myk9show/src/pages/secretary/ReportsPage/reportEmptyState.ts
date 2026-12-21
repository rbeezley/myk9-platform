/**
 * MYK9-3317: when a report has nothing to print. The preview already says "No entries found for
 * this selection" for these; Print used to stay on and fire a confusing toast. This is the one
 * answer both the preview's notice and the disabled Print button read, so they cannot disagree.
 *
 * Only a report whose output IS its entries can be empty. A report that says something without
 * entries (`rendersWithoutEntries`: class-driven tables, a flyer, a schedule, a blank steward
 * form, the financial report) always prints, and a download-only form has its own notice.
 * Entries the reports drop (withdrawn, pulled, moved) do not count: the page would be blank.
 */
import type { ReportDefinition } from '@/lib/reports/types';
import type { DbClass, DbEntry, DbTrial } from '@/types/database-mappings';

import { isLiveEntry } from '@/lib/reports/akcReportAccounting';
import { buildPages, selectionHasEntries } from './reportPreviewPages';
import { FOREIGN_REPORT_NOTICE_ID } from './reportScopedRegistries';
import { getReportRenderingMode } from './reportRenderingMode';

/** The preview's empty notice; the disabled Print button points at it. */
export const EMPTY_REPORT_NOTICE_ID = 'empty-report-notice';

/** Reports with their own panel that never reaches the preview's empty check. */
const OWN_PANEL_REPORT_IDS: ReadonlySet<string> = new Set(['armband-labels', 'result-labels']);

/**
 * Reports that list only dogs still expected to run (the run, score and results sheets and the
 * catalog). The others, such as the result catalog, also print withdrawals, so any entry counts.
 */
const LIVE_ENTRIES_ONLY_REPORT_IDS: ReadonlySet<string> = new Set([
  'check-in-sheet',
  'scoresheet',
  'results-sheet',
  'show-catalog',
]);

export function reportHasNothingToPrint(input: {
  report: ReportDefinition | undefined;
  /** False while any data is still loading or unavailable: that is not "empty". */
  dataReady: boolean;
  trialId: string;
  classId: string;
  trials: DbTrial[] | null | undefined;
  classes: DbClass[] | null | undefined;
  entries: DbEntry[] | null | undefined;
}): boolean {
  const { report, dataReady, trialId, classId, trials, classes } = input;
  const allEntries = input.entries;
  if (!dataReady) return false;
  if (
    report &&
    (report.pdfOnly || report.rendersWithoutEntries || OWN_PANEL_REPORT_IDS.has(report.id))
  ) {
    return false;
  }
  const renderingMode = report ? getReportRenderingMode(report) : 'class';
  const entries =
    report && LIVE_ENTRIES_ONLY_REPORT_IDS.has(report.id)
      ? (allEntries ?? []).filter(e =>
          isLiveEntry({ entryStatus: e.entry_status, checkInStatus: e.check_in_status })
        )
      : allEntries;
  // A per-trial report on a show with no trials has its own notice (NoTrialsNotice).
  if (renderingMode === 'trial' && (trials ?? []).length === 0) return false;
  const pages =
    renderingMode === 'class' ? buildPages(trialId, classId, trials, classes, entries) : [];
  return !selectionHasEntries({
    renderingMode,
    report,
    trialId,
    classId,
    trials,
    classes,
    entries,
    pages,
  });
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
