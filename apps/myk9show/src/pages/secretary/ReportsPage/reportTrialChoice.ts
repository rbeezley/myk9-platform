/**
 * MYK9-3808: what the Trial picker offers for a report. A form that can only be made for one trial
 * has no "All Trials", and a show with one trial that fits has nothing to pick.
 */
import { getOfficialPdfReportConfig } from '@/features/organization-forms/officialPdfReports';
import type { ReportDefinition } from '@/lib/reports/types';
import { isReportForeignToScope, type TrialReportOption } from './reportScopedRegistries';

/** Reports with an on-screen version of every trial whose Download still needs a single one. */
const DOWNLOAD_NEEDS_TRIAL_IDS: ReadonlySet<string> = new Set([
  'scoresheet',
  'judges-certification',
  'akc-scent-work-transfer-form',
]);

/** A download-only form that does not cover the show: nothing can be made for "All Trials". */
export function reportRequiresOneTrial(report: ReportDefinition | undefined): boolean {
  return !!report?.pdfOnly && report.scopes.includes('trial') && !report.scopes.includes('show');
}

function downloadNeedsTrial(report: ReportDefinition): boolean {
  if (DOWNLOAD_NEEDS_TRIAL_IDS.has(report.id)) return true;
  const config = getOfficialPdfReportConfig(report.id, null);
  return config !== null && !config.showWide;
}

export interface TrialChoice {
  /** The trial the report is built for: the user's pick, or the only one that fits. */
  trialId: string;
  /** The trials the picker lists. */
  options: TrialReportOption[];
  offersAll: boolean;
}

export function resolveTrialChoice(
  report: ReportDefinition | undefined,
  trials: TrialReportOption[],
  pickedTrialId: string
): TrialChoice {
  const unchanged = { trialId: pickedTrialId, options: trials, offersAll: true };
  if (!report) return unchanged;
  const requiresOne = reportRequiresOneTrial(report);
  if (!requiresOne && !downloadNeedsTrial(report)) return unchanged;

  // An unreadable registry never hides a trial.
  const fitting = trials.filter(trial => !isReportForeignToScope(report.id, trials, trial.id));
  // No trial fits: a deep-linked foreign form, which the page already explains.
  const only = fitting.length === 1 ? fitting[0] : undefined;
  if (only) {
    return {
      trialId: pickedTrialId === 'all' ? only.id : pickedTrialId,
      options: fitting,
      offersAll: false,
    };
  }
  if (!requiresOne || fitting.length === 0) return unchanged;
  return { trialId: pickedTrialId, options: fitting, offersAll: false };
}
