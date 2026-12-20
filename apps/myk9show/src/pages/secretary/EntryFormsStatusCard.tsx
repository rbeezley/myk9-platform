import { useMemo } from 'react';
import { useLocation } from 'react-router-dom';

import { getPublishRequirementsHref } from '@/features/publishing/publishAttention';
import { useShowJudgesForChecks } from '@/features/publishing/useShowJudgesForChecks';
import { EntryStatusCard } from '@/features/show-map/cockpit/EntryStatusCard';
import { useFastShowDetails } from '@/hooks/useFastShowDetails';
import { useNow } from '@/hooks/useNow';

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
  // The same judges read as Show Desk: unchecked (not "none") while the roster read isn't current.
  const { forChecks: judges } = useShowJudgesForChecks(showId, show?.assignedJudges, classes);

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
      stepsHref={getPublishRequirementsHref(showId)}
    />
  );
}
