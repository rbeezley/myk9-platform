import { useMemo } from 'react';
import { useLocation } from 'react-router-dom';

import { getPublishRequirementsHref } from '@/features/publishing/publishAttention';
import { EntryStatusCard } from '@/features/show-map/cockpit/EntryStatusCard';
import { useFastShowDetails } from '@/hooks/useFastShowDetails';
import { useNow } from '@/hooks/useNow';

import { associateShowTrials } from './associateShowTrials';
import { useShowDeskScheduleRead } from './useShowDeskScheduleRead';

/**
 * MYK9-3246: the entry status card lives on Entry Forms, the home of "can exhibitors enter?".
 * It reads the same show and trials as Show Desk; its steps are the server's publish blockers (the
 * "Required to publish" group on Needs Attention), and its "Finish N steps" goes there.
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
  const { trials, hasConfirmedSnapshot } = useShowDeskScheduleRead();
  const now = new Date(useNow(60_000));

  const showTrials = useMemo(() => associateShowTrials(trials, showId), [showId, trials]);
  // Empty trials from an unread or failed schedule would state wrong entry times, so the card
  // waits for a confirmed read (as Show Desk does).
  if (!show || !hasConfirmedSnapshot) return null;
  return (
    <EntryStatusCard
      show={show}
      trials={showTrials}
      now={now}
      lateEntryReason={lateEntryReason}
      previewReturnTo={`${location.pathname}${location.search}`}
      stepsHref={getPublishRequirementsHref(showId)}
    />
  );
}
