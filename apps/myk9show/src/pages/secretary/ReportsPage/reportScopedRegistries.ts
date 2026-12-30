import { getReportById, isReportOutsideRegistries } from '@/lib/reports/reportRegistry';
import type { ReportDefinition } from '@/lib/reports/types';
import { resolveConfiguredRegistryId, type RegistryId } from '@/features/registries';

export type TrialReportOption = {
  id: string;
  name: string;
  trial_number: string;
  date: string;
  registry_id?: string | null;
};

const KNOWN_REGISTRY_IDS: readonly RegistryId[] = ['AKC', 'UKC', 'ASCA'];

/**
 * The registries of the trial(s) the secretary is looking at, or `undefined`
 * (= leave the catalog unfiltered) when that cannot be said for certain.
 */
export function getScopedRegistryIds(
  trials: readonly TrialReportOption[],
  trialId: string
): RegistryId[] | undefined {
  if (trials.length === 0) return undefined;

  const scopedTrials = trialId === 'all' ? trials : trials.filter(trial => trial.id === trialId);
  if (scopedTrials.length === 0) return undefined;

  const ids = new Set<RegistryId>();
  for (const trial of scopedTrials) {
    const normalized = resolveConfiguredRegistryId(trial.registry_id);
    if (!normalized || !KNOWN_REGISTRY_IDS.includes(normalized)) {
      // An unexpected value should never hide a form. Leave the catalog
      // unfiltered until the data contract is corrected.
      return undefined;
    }
    ids.add(normalized);
  }
  return [...ids];
}

/**
 * The paper layouts on offer. A layout that is one registry's own form is offered only when every
 * trial in the selection is that registry's (MYK9-3818).
 */
export function offeredLayoutOptions(
  report: ReportDefinition | undefined,
  trials: readonly TrialReportOption[],
  trialId: string
) {
  const registries = getScopedRegistryIds(trials, trialId);
  return report?.layoutOptions?.filter(
    option => !option.registry || registries?.every(id => id === option.registry)
  );
}

/**
 * True when the report belongs to a registry the selected trial (or, with no
 * trial selected, the show) is not in. A deep link keeps such a report
 * reachable, so the page must say so and withhold Print and Download.
 */
export function isReportForeignToScope(
  reportId: string,
  trials: readonly TrialReportOption[],
  trialId: string
): boolean {
  const report = getReportById(reportId);
  return !!report && isReportOutsideRegistries(report, getScopedRegistryIds(trials, trialId));
}

/** The preview's foreign-report notice; the disabled Print button points at it. */
export const FOREIGN_REPORT_NOTICE_ID = 'foreign-report-notice';
