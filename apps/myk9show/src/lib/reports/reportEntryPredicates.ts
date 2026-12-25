/**
 * MYK9-3317: for each report whose output is its entries, the ONE row predicate that report
 * builds its rows with. "Nothing to print" asks this same predicate, so the Print button and the
 * preview notice cannot say a report is empty while it lists a row (or the reverse).
 *
 * Declared per report, next to the registry. A report absent from the map lists any entry the
 * selection holds. Do not add a hand-kept id set for a new report: name the function the report
 * itself calls, so the two cannot drift. `reportEntryPredicates.test.ts` fails when an
 * entry-driven registry report is not declared here.
 */
import { entriesAtClosing } from '@/features/organization-forms/akcTrialSecretaryReportPolicy';
import { isListedOnReport, isLiveEntry } from './akcReportAccounting';
import { isEntryListedOnCheckIn } from './runSheetEntries';
import type { ReportEntry } from './types';

export type ReportRowPredicate = (entry: ReportEntry) => boolean;

/** The check-in sheet's rows (`buildPacketEntries`): Withdrawn, Pulled and Absent dogs are listed. */
const listedOnCheckIn: ReportRowPredicate = entry =>
  !entry.awaitingRegistrationNumber && isEntryListedOnCheckIn(entry);

/**
 * The score sheet prints a page for any class that lists a dog on check-in, even when none of
 * them runs (the renderer says so on that page), so it gates on the same rows as check-in.
 */
const hasScoreSheetPage: ReportRowPredicate = listedOnCheckIn;

const live: ReportRowPredicate = entry => isLiveEntry(entry);

export const REPORT_ROW_PREDICATES: Readonly<Record<string, ReportRowPredicate>> = {
  'check-in-sheet': listedOnCheckIn,
  scoresheet: hasScoreSheetPage,
  // `listedReportEntries`: keeps withdrawn and absent dogs, drops the moved-from half.
  'results-sheet': isListedOnReport,
  // The result catalog's `catalogRows` is `listedReportEntries` too: it prints withdrawals.
  'result-catalog': isListedOnReport,
  // `liveReportEntries`, with held (awaiting registration number) dogs left off the paper.
  'show-catalog': entry => !entry.awaitingRegistrationNumber && isLiveEntry(entry),
  'show-entry-counts': live,
  'trial-entry-counts': live,
  'breed-entry-counts': live,
  'akc-scent-work-entry-form': live,
  'akc-scent-work-transfer-form': live,
  // `entriesAtClosing`: accepted entries, without the superseded half of a move-up.
  'trial-secretary-report': entry => entriesAtClosing([entry]).length > 0,
};

/** The report's row predicate, or undefined when it lists any entry the selection holds. */
export function reportRowPredicate(reportId: string): ReportRowPredicate | undefined {
  return REPORT_ROW_PREDICATES[reportId];
}
