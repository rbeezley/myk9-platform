import { useExhibitorResults } from '@/hooks/queries/useExhibitorResults';
import { onlyReleasedResults } from '@/hooks/queries/releasedExhibitorResults';
import { useManualResultsQuery } from '@/hooks/queries/useManualResultsDatabase';
import { useTitleProgress } from '@/hooks/useTitleProgress';
import { useDogActivity } from '@/features/_shared/hooks/useDogActivity';
import { getEntryDisplayDate } from '@/features/_shared/dogActivity';
import { buildSportTrails, currentStep } from '../TitleTracking/titleTrails';
import { buildTrainingSuggestions, type SuggestionInput } from './trainingSuggestions';
import { TRAINING_ELEMENTS } from './trainingElements';

const NQ_STATUSES = new Set(['nq', 'non_qualifying']);

/** Only Q and NQ runs say anything about how a search went. */
const countsAsRun = (status: string) => status === 'qualified' || NQ_STATUSES.has(status);

export function useTrainingSuggestions(dogId: string, sessions: SuggestionInput['sessions']) {
  const platformQuery = useExhibitorResults(dogId, { refreshWhileOpen: false });
  const manualQuery = useManualResultsQuery(dogId);
  const { progressBySport, titles } = useTitleProgress(dogId);
  const { upcoming } = useDogActivity(dogId);

  // A rate over half the history can be the opposite of the truth, so wait for both sources.
  const historyKnown = [platformQuery, manualQuery].every(q => !q.isLoading && !q.isError);
  const platform = (historyKnown && platformQuery.data) || [];
  const manual = (historyKnown && manualQuery.data) || [];

  const runs = [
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

  const nearTitles = Object.values(progressBySport).flatMap(progress =>
    buildSportTrails(progress, titles).tracks.flatMap(({ element, steps }) => {
      const step = currentStep(steps);
      return step && step.earnedLegs > 0 && step.requiredLegs - step.earnedLegs === 1
        ? [{ element, abbreviation: step.abbreviation }]
        : [];
    })
  );

  return buildTrainingSuggestions({
    elements: TRAINING_ELEMENTS,
    runs,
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
