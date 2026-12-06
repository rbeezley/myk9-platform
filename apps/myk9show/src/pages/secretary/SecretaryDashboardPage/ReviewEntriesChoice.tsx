import { useCallback, useMemo, type ReactNode } from 'react';
import { groupEntriesByShowRegistration } from '@/components/entries/management/showRegistrationProjection';
import { useDecisionEmailedStatusChange } from '@/components/entries/management/useDecisionEmailedStatusChange';
import { isShowClosedForEntries } from '@/features/show-map/closedShowEntryBlock';
import { getEntryManagementHref } from '@/features/entry-operations/entryAttentionRoutes';
import { useEntryDecisionLifecycleEmails } from '@/features/lifecycle-emails';
import { showSendsDecisionEmailsUnasked } from '@/features/lifecycle-emails/decisionEmail';
import { useEntryManagementActions } from '@/hooks/useEntryManagementActions';
import { useEntryManagementData } from '@/hooks/useEntryManagementData';
import { useIsOnline } from '@/hooks/useNetworkStatus';
import { useShowStore } from '@/store/showStore';
import { EntryStatus } from '@/types/show-registration-types';
import { ReviewEntriesCard, type ReviewChoiceId } from './ReviewEntriesCard';
import { buildReviewCardModel, pendingEntryIds } from './reviewCardModel';

const STATUS_FOR: Record<ReviewChoiceId, EntryStatus> = {
  accept: EntryStatus.ACCEPTED,
  waitlist: EntryStatus.WAITLIST,
  decline: EntryStatus.REJECTED,
};

/**
 * The Needs attention "Review N entries" item answered in place (MYK9-2833). It reads and writes
 * through the Entries page's own hooks, so an Accept or Waitlist gets the same Undo toast and the
 * same decision-email step the review screen gives it, and a Decline is the same status change.
 * Whenever the card cannot be trusted (still loading, a failed read, a closed show, nothing it
 * may answer) it renders `fallback`, the plain link, so the item never disappears.
 */
export function ReviewEntriesChoice({
  showId,
  showName,
  fallback,
}: {
  showId: string;
  showName: string;
  fallback: ReactNode;
}) {
  const data = useEntryManagementData(showId);
  const { entries, setEntries, setError, user, loadError, isLoading, loadedEntriesShowId } = data;
  const online = useIsOnline();
  const showRecord = useShowStore(state => state.shows.find(show => show.id === showId));
  const isShowClosed = isShowClosedForEntries(showRecord?.status);

  const actions = useEntryManagementActions({
    entries,
    setEntries,
    selectedShowId: showId,
    setError,
    user,
    isShowClosed,
  });
  const lifecycleEmails = useEntryDecisionLifecycleEmails({
    showId,
    showName,
    entries,
    sendUnasked: showSendsDecisionEmailsUnasked(showRecord),
  });
  const decided = useDecisionEmailedStatusChange({
    entries,
    showName,
    lifecycleEmails,
    onStatusChange: actions.handleStatusChange,
    onBulkStatusChange: actions.handleEnrollmentBulkStatusChange,
  });

  const model = useMemo(
    () => buildReviewCardModel(groupEntriesByShowRegistration(entries)),
    [entries]
  );

  const onChoose = useCallback<Parameters<typeof ReviewEntriesCard>[0]['onChoose']>(
    (id, group) => {
      const ids = pendingEntryIds(group);
      if (ids.length === 0) return;
      void decided.onBulkStatusChange(ids, STATUS_FOR[id]);
    },
    [decided]
  );

  const ready = loadedEntriesShowId === showId && !isLoading && !loadError;
  if (!ready || isShowClosed || !model.next) return <>{fallback}</>;

  return (
    <>
      <ReviewEntriesCard
        model={model}
        openHref={getEntryManagementHref({ showId, attention: 'pending', mode: 'review' })}
        offline={!online}
        busy={actions.isProcessing}
        onChoose={onChoose}
      />
      {lifecycleEmails.dialog}
    </>
  );
}
