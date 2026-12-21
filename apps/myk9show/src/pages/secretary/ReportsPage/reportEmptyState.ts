/**
 * MYK9-3317: when a report has nothing to print. The preview already says "No entries found for
 * this selection" for these; Print used to stay on and fire a confusing toast. This is the one
 * answer both the preview's notice and the disabled Print button read, so they cannot disagree.
 *
 * Only a report whose output IS its entries can be empty. A report that says something without
 * entries (`rendersWithoutEntries`: zero-count summaries, a flyer, a schedule, a blank steward
 * form, the financial report) always prints, and a download-only form has its own notice.
 */
import type { ReportDefinition } from '@/lib/reports/types';
import type { DbClass, DbEntry, DbTrial } from '@/types/database-mappings';

import { buildPages, selectionHasEntries } from './reportPreviewPages';
import { getReportRenderingMode } from './reportRenderingMode';

/** The preview's empty notice; the disabled Print button points at it. */
export const EMPTY_REPORT_NOTICE_ID = 'empty-report-notice';

/** Reports with their own panel that never reaches the preview's empty check. */
const OWN_PANEL_REPORT_IDS: ReadonlySet<string> = new Set(['armband-labels', 'result-labels']);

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
  const { report, dataReady, trialId, classId, trials, classes, entries } = input;
  if (!dataReady) return false;
  if (
    report &&
    (report.pdfOnly || report.rendersWithoutEntries || OWN_PANEL_REPORT_IDS.has(report.id))
  ) {
    return false;
  }
  const renderingMode = report ? getReportRenderingMode(report) : 'class';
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
