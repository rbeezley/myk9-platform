import { useMemo } from 'react';

import { useTrialOfficials } from '@/hooks/queries/useTrialOfficials';
import {
  useUKCJudgeNumbers,
  useUKCTrialReportContext,
} from '@/hooks/queries/useUKCTrialReportContext';
import {
  buildClassReportProps,
  buildShowWideReportProps,
  buildTrialReportProps,
} from './reportDataMapping';
import { getReportById } from '@/lib/reports/reportRegistry';
import { isShowWideOfficialPdfReport } from '@/features/organization-forms/officialPdfReports';
import { resolveConfiguredRegistryId } from '@/features/registries';
import { useAKCOfficialPdfAction } from './useAKCOfficialPdfAction';

// The UKC forms that print the officials, and those that print the club and judge numbers.
const UKC_OFFICIALS_REPORT_TYPES = new Set(['ukc-nosework-trial-report', 'trial-secretary-report']);
const UKC_JUDGE_FORM_TYPES = new Set([
  'ukc-nosework-judges-book-element',
  'ukc-nosework-judges-book-handler-discrimination',
  'ukc-nosework-trial-score-sheet',
]);

// The non-UKC forms that print the named officials (MYK9-1386, MYK9-3683).
// 'trial-secretary-report' also serves UKC, which reads them through the UKC context above.
const OFFICIALS_REPORT_TYPES = new Set([
  'trial-chairman-report',
  'trial-secretary-report',
  'asca-scent-detection-trial-report',
  'asca-scent-detection-trial-roster',
]);

/** The page's official-form download: the report props it builds, and the action over them. */
export function useOfficialReportDownload(input: {
  reportType: string;
  showId: string | undefined;
  currentShowName: string | undefined;
  show: Parameters<typeof buildTrialReportProps>[0]['show'] | null | undefined;
  trials: unknown;
  classes: unknown;
  entries: unknown;
  trialId: string;
  classId: string;
  dogId: string;
  sortOrder: string;
  isReady: boolean;
}) {
  const { reportType, showId, currentShowName, show, trialId, classId, dogId, sortOrder, isReady } =
    input;
  const trials = input.trials as Parameters<typeof buildTrialReportProps>[0]['trials'];
  const classes = input.classes as Parameters<typeof buildTrialReportProps>[0]['classes'];
  const entries = input.entries as Parameters<typeof buildTrialReportProps>[0]['entries'];

  // Scoped by the selected trial's actual registry, not just the reportType
  // string: 'trial-secretary-report' serves both AKC and UKC trials, and the
  // AKC one never reads this context, so it should not fetch officials'
  // personal contact data it will never print (MYK9-828 review).
  const selectedTrialIsUKC = useMemo(() => {
    const trial = (
      trials as unknown as Array<{ id: string; registry_id?: string | null }> | undefined
    )?.find(t => t.id === trialId);
    // The raw row, not mapped props: resolve without the dev-time throw, as readTrialRegistryId does.
    return resolveConfiguredRegistryId(trial?.registry_id) === 'UKC';
  }, [trials, trialId]);

  const printsUKCOfficials = UKC_OFFICIALS_REPORT_TYPES.has(reportType) && selectedTrialIsUKC;
  const isUKCJudgeForm = UKC_JUDGE_FORM_TYPES.has(reportType) && selectedTrialIsUKC;
  const ukcTrialReportContextQuery = useUKCTrialReportContext(
    show?.id,
    printsUKCOfficials || isUKCJudgeForm,
    { withOfficials: printsUKCOfficials }
  );
  const ukcJudgeNumbersQuery = useUKCJudgeNumbers(show?.assignedJudges, isUKCJudgeForm);

  const officialsQuery = useTrialOfficials(
    show?.id,
    OFFICIALS_REPORT_TYPES.has(reportType) && !selectedTrialIsUKC && trialId !== 'all'
  );

  const omitHeldEntries = getReportById(reportType)?.excludesHeldEntries === true;

  const officialPdfProps = useMemo(() => {
    const report = getReportById(reportType);
    if (show && report && isShowWideOfficialPdfReport(reportType)) {
      return buildShowWideReportProps({
        report,
        show,
        trials: trials ?? [],
        classes: classes ?? [],
        entries: entries ?? [],
        sortOrder,
      });
    }
    if (!show || trialId === 'all') return null;
    const props = buildTrialReportProps({
      show,
      trials,
      classes,
      entries,
      scope:
        trialId === 'all'
          ? { kind: 'show', showId: show.id }
          : { kind: 'trial', showId: show.id, trialId },
      sortOrder,
      omitHeldEntries,
    })[0];
    if (!props) return null;
    return {
      ...props,
      ukcTrialReportContext: ukcTrialReportContextQuery.data ?? null,
      officials: officialsQuery.data ?? null,
      ...(ukcJudgeNumbersQuery.data ? { ukcJudgeNumbers: ukcJudgeNumbersQuery.data } : {}),
    };
  }, [
    show,
    trials,
    classes,
    entries,
    trialId,
    sortOrder,
    omitHeldEntries,
    ukcTrialReportContextQuery.data,
    officialsQuery.data,
    ukcJudgeNumbersQuery.data,
    reportType,
  ]);

  const officialClassPdfProps = useMemo(() => {
    if (!show || trialId === 'all' || classId === 'all') return null;
    return buildClassReportProps({
      show,
      trials,
      classes,
      entries,
      scope: { kind: 'class', showId: show.id, trialId, classId },
      sortOrder,
      omitHeldEntries,
    });
  }, [show, trials, classes, entries, trialId, classId, sortOrder, omitHeldEntries]);

  return useAKCOfficialPdfAction({
    reportType,
    showId,
    showName: show?.name,
    currentShowName,
    isDataReady: isReady,
    hasShow: Boolean(show),
    trialId,
    classId,
    dogId,
    officialPdfProps,
    officialClassPdfProps,
    ukcTrialReportContextLoading:
      ((printsUKCOfficials || isUKCJudgeForm) && ukcTrialReportContextQuery.isFetching) ||
      (isUKCJudgeForm && ukcJudgeNumbersQuery.isFetching),
    // MYK9-3513: isFetching, so a re-read after an officials save is not downloaded over.
    officialsLoading: officialsQuery.isFetching,
  });
}
