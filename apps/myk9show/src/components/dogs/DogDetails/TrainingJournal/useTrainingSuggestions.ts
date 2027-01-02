import { useExhibitorResults } from '@/hooks/queries/useExhibitorResults';
import { onlyReleasedResults } from '@/hooks/queries/releasedExhibitorResults';
import { useManualResultsQuery } from '@/hooks/queries/useManualResultsDatabase';
import { useTitleProgress } from '@/hooks/useTitleProgress';
import { useDogActivity } from '@/features/_shared/hooks/useDogActivity';
import { getEntryDisplayDate } from '@/features/_shared/dogActivity';
import { buildSportTrails, currentStep } from '../TitleTracking/titleTrails';
import {
  buildTrainingSuggestions,
  type SuggestionInput,
  type SuggestionRun,
} from './trainingSuggestions';
import { TRAINING_ELEMENTS } from './trainingElements';

const NQ_STATUSES = new Set(['nq', 'non_qualifying']);

/** Only Q and NQ runs say anything about how a search went. */
const countsAsRun = (status: string) => status === 'qualified' || NQ_STATUSES.has(status);

/**
 * The dog's whole run history, or undefined while either source has not been read. A rate or a
 * "one more run" over half the history can be the opposite of the truth. Judged on the data, not
 * the status flags: a query paused offline is neither loading nor in error.
 */
function completeRuns(
  dogId: string,
  platform: ReturnType<typeof useExhibitorResults>['data'],
  manual: ReturnType<typeof useManualResultsQuery>['data']
): SuggestionRun[] | undefined {
  if (!platform || !manual) return undefined;
  return [
    ...onlyReleasedResults(platform)
      .filter(r => r.dogId === dogId && r.classElement && countsAsRun(r.resultStatus))
      .map(r => ({
        element: r.classElement!,
        date: r.showDate,
        qualified: r.resultStatus === 'qualified',
      })),
    ...manual
      .filter(r => countsAsRun(r.result_status))
      .map(r => ({
        element: r.element,
        date: r.trial_date,
        qualified: r.result_status === 'qualified',
      })),
  ];
}

export function useTrainingSuggestions(dogId: string, sessions: SuggestionInput['sessions']) {
  const { data: platform } = useExhibitorResults(dogId, { refreshWhileOpen: false });
  const { data: manual } = useManualResultsQuery(dogId);
  const { progressBySport, titles } = useTitleProgress(dogId);
  const { upcoming } = useDogActivity(dogId);
  const runs = completeRuns(dogId, platform, manual);

  // Title progress counts the same two sources, so it waits for them too.
  const nearTitles = Object.values(runs ? progressBySport : {}).flatMap(progress =>
    buildSportTrails(progress, titles).tracks.flatMap(({ element, steps }) => {
      const step = currentStep(steps);
      return step && step.earnedLegs > 0 && step.requiredLegs - step.earnedLegs === 1
        ? [{ element, abbreviation: step.abbreviation }]
        : [];
    })
  );

  return buildTrainingSuggestions({
    elements: TRAINING_ELEMENTS,
    runs: runs ?? [],
    upcoming: upcoming.flatMap(entry => {
      const date = getEntryDisplayDate(entry);
      const className = entry.class?.name;
      return date && className ? [{ className, date: date.slice(0, 10) }] : [];
    }),
    nearTitles,
    sessions,
    today: new Date(),
  });
}
