import { useMemo } from 'react';
import { useLocation } from 'react-router-dom';

import { PUBLISH_STEPS_ANCHOR } from '@/features/show-map/cockpit/BeforeYouCanPublishSection';
import { EntryStatusCard } from '@/features/show-map/cockpit/EntryStatusCard';
import { getShowHomeHref } from '@/features/show-map/cockpit/cockpitRoutes';
import { resolveOverviewJudgesWithRoster } from '@/components/shows/overview/overviewJudges';
import { useFastShowDetails } from '@/hooks/useFastShowDetails';
import { useNow } from '@/hooks/useNow';
import { useShowJudges } from '@/hooks/queries/useShowJudges';

import { associateShowTrials } from './associateShowTrials';
import { useShowDeskScheduleRead } from './useShowDeskScheduleRead';

/**
 * MYK9-3246: the entry status card lives on Entry Forms, the home of "can exhibitors enter?".
 * It reads the same show, trials, classes and judges as Show Desk (the publish steps it counts are
 * the ones Show Desk lists), and its "Finish N steps" goes to that list.
 */
export function EntryFormsStatusCard({
  showId,
  lateEntryReason,
}: {
  showId: string;
  lateEntryReason?: string | undefined;
}) {
  const location = useLocation();
  const { show } = useFastShowDetails(showId);
  const { trials, trialClasses, hasConfirmedSnapshot } = useShowDeskScheduleRead();
  const { data: roster = [] } = useShowJudges(showId);
  const now = new Date(useNow(60_000));

  const showTrials = useMemo(() => associateShowTrials(trials, showId), [showId, trials]);
  const classes = useMemo(
    () =>
      showTrials.flatMap(trial =>
        (trialClasses[trial.id] ?? []).map(cls => ({
          id: cls.id,
          trialId: trial.id,
          name: `${cls.element} ${cls.level}`,
          element: cls.element,
          level: cls.level,
          section: cls.section || '',
          judgeName: cls.judgeName || '',
          judgeId: cls.judgeId || undefined,
        }))
      ),
    [showTrials, trialClasses]
  );
  const judges = useMemo(
    () => resolveOverviewJudgesWithRoster(show?.assignedJudges, roster, classes),
    [classes, roster, show?.assignedJudges]
  );

  // Empty trials and classes from an unread or failed schedule would state wrong publishing
  // requirements and entry times, so the card waits for a confirmed read (as Show Desk does).
  if (!show || !hasConfirmedSnapshot) return null;
  return (
    <EntryStatusCard
      show={show}
      trials={showTrials}
      classes={classes}
      now={now}
      judges={judges}
      lateEntryReason={lateEntryReason}
      previewReturnTo={`${location.pathname}${location.search}`}
      stepsHref={`${getShowHomeHref({ showId, state: { statuses: [] } })}#${PUBLISH_STEPS_ANCHOR}`}
    />
  );
}
