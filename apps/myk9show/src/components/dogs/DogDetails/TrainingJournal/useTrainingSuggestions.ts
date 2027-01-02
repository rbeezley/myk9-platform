import { useExhibitorResults } from '@/hooks/queries/useExhibitorResults';
import { onlyReleasedResults } from '@/hooks/queries/releasedExhibitorResults';
import {
  useManualResultsQuery,
  useQualifyingManualResultsQuery,
} from '@/hooks/queries/useManualResultsDatabase';
import { useTitleProgress } from '@/hooks/useTitleProgress';
import { useDogActivity } from '@/features/_shared/hooks/useDogActivity';
import { getEntryDisplayDate } from '@/features/_shared/dogActivity';
import { buildSportTrails, currentStep } from '../TitleTracking/titleTrails';
import { buildTrainingSuggestions, type SuggestionInput } from './trainingSuggestions';
import { TRAINING_ELEMENTS } from './trainingElements';

const NQ_STATUSES = new Set(['nq', 'non_qualifying']);

/** Only Q and NQ runs say anything about how a search went. */
const countsAsRun = (status: string) => status === 'qualified' || NQ_STATUSES.has(status);

/**
 * A read's rows, or undefined unless they can be trusted as current and whole. Loading, failed,
 * stale after a failed refresh and paused offline with nothing cached all give undefined.
 */
function wasRead<T>(query: { data?: T | undefined; isSuccess: boolean; isError: boolean }) {
  return query.isSuccess && !query.isError ? query.data : undefined;
}

/**
 * The dog's runs and the titles one run away, or nothing while any source behind them is unread:
 * a rate or a "one more run" over half the history can be the opposite of the truth. Title
 * progress reads qualifying manual results through its own query, so that one is checked too.
 */
function useResultEvidence(dogId: string): Pick<SuggestionInput, 'runs' | 'nearTitles'> {
  const platform = wasRead(useExhibitorResults(dogId, { refreshWhileOpen: false }));
  const manual = wasRead(useManualResultsQuery(dogId));
  const qualifying = wasRead(useQualifyingManualResultsQuery(dogId));
  const { progressBySport, titles } = useTitleProgress(dogId);

  if (!platform || !manual || !qualifying) return { runs: [], nearTitles: [] };

  const runs = [
    ...onlyReleasedResults(platform)
      .filter(r => r.dogId === dogId && r.classElement && countsAsRun(r.resultStatus))
      .map(r => ({
        element: r.classElement!,
        date: r.showDate,
        qualified: r.resultStatus === 'qualified',
        reason: r.disqualificationReason,
      })),
    ...manual
      .filter(r => countsAsRun(r.result_status))
      .map(r => ({
        element: r.element,
        date: r.trial_date,
        qualified: r.result_status === 'qualified',
      })),
  ];

  const nearTitles = Object.values(progressBySport).flatMap(progress =>
    buildSportTrails(progress, titles).tracks.flatMap(({ element, steps }) => {
      const step = currentStep(steps);
      return step && step.earnedLegs > 0 && step.requiredLegs - step.earnedLegs === 1
        ? [{ element, abbreviation: step.abbreviation }]
        : [];
    })
  );

  return { runs, nearTitles };
}

export function useTrainingSuggestions(dogId: string, sessions: SuggestionInput['sessions']) {
  const evidence = useResultEvidence(dogId);
  const { upcoming } = useDogActivity(dogId);

  return buildTrainingSuggestions({
    elements: TRAINING_ELEMENTS,
    ...evidence,
    upcoming: upcoming.flatMap(entry => {
      const date = getEntryDisplayDate(entry);
      const className = entry.class?.name;
      return date && className ? [{ className, date: date.slice(0, 10) }] : [];
    }),
    sessions,
    today: new Date(),
  });
}
