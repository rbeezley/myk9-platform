import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { groupEntriesByShowRegistration } from '@/components/entries/management/showRegistrationProjection';
import { useDecisionEmailedStatusChange } from '@/components/entries/management/useDecisionEmailedStatusChange';
import { isShowClosedForEntries } from '@/features/show-map/closedShowEntryBlock';
import { getEntryManagementHref } from '@/features/entry-operations/entryAttentionRoutes';
import { useEntryDecisionLifecycleEmails } from '@/features/lifecycle-emails';
import { showSendsDecisionEmailsUnasked } from '@/features/lifecycle-emails/decisionEmail';
import { useEntryManagementActions } from '@/hooks/useEntryManagementActions';
import { useEntryManagementData } from '@/hooks/useEntryManagementData';
import { PENDING_ENTRIES_KEY } from '@/hooks/queries/usePendingEntries';
import { useIsOnline } from '@/hooks/useNetworkStatus';
import { useShowStore } from '@/store/showStore';
import { EntryStatus } from '@/types/show-registration-types';
import { InlineChoiceCard } from '@/components/common/InlineChoiceCard';
import { ReviewEntriesCard, type ReviewChoiceId } from './ReviewEntriesCard';
import { buildReviewCardModel, pendingEntryIds, reviewResultLine } from './reviewCardModel';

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
  live,
  fallback,
}: {
  showId: string;
  showName: string;
  /** The dashboard's own list still has this item. A retained card whose item left it was never answered here is gone. */
  live: boolean;
  fallback: ReactNode;
}) {
  // A card for a show in the background must not become the Entries page's remembered show.
  const data = useEntryManagementData(showId, { rememberShow: false });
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
      const stillWaiting = Math.max(0, model.waiting - 1);
      void decided.onBulkStatusChange(ids, STATUS_FOR[id], undefined, {
        successMessage: changed => reviewResultLine(id, changed, stillWaiting),
      });
    },
    [decided, model.waiting]
  );

  const ready = loadedEntriesShowId === showId && !isLoading && !loadError;

  // The dashboard's own count is a separate read, and it is NOT re-read during the visit: the card
  // stays on screen after the last form ("All reviewed") so an Undo and a decision-email preview
  // keep working, whichever show they belong to. The count is re-read when the card goes away
  // (leaving the dashboard), if a decision or Undo changed it.
  const queryClient = useQueryClient();
  const refreshRef = useRef(() => {});
  useEffect(() => {
    refreshRef.current = () => {
      void queryClient.invalidateQueries({ queryKey: [PENDING_ENTRIES_KEY] });
    };
  }, [queryClient]);
  // Adjusted while rendering (React's derive-state pattern): the first count read is the baseline,
  // every later difference is a decision or an Undo.
  const [seen, setSeen] = useState<{ waiting: number | null; changes: number }>({
    waiting: null,
    changes: 0,
  });
  if (ready && seen.waiting !== model.waiting) {
    setSeen({
      waiting: model.waiting,
      changes: seen.waiting === null ? 0 : seen.changes + 1,
    });
  }
  const countChanged = useRef(false);
  useEffect(() => {
    if (seen.changes > 0) countChanged.current = true;
  }, [seen.changes]);
  useEffect(
    () => () => {
      if (countChanged.current) refreshRef.current();
    },
    []
  );

  const reviewedAll = ready && seen.changes > 0 && model.waiting === 0;
  const showCard = ready && !isShowClosed && model.next !== null;
  const openHref = getEntryManagementHref({ showId, attention: 'pending', mode: 'review' });
  return (
    <>
      {showCard ? (
        <ReviewEntriesCard
          showName={showName}
          model={model}
          openHref={openHref}
          offline={!online}
          busy={actions.isProcessing}
          onChoose={onChoose}
        />
      ) : reviewedAll ? (
        <InlineChoiceCard
          testId="review-entries-done"
          heading="All entries reviewed"
          detail={`${showName} · No entries to review. You're caught up.`}
          choices={[{ id: 'open', label: 'Open entries', href: openHref }]}
        />
      ) : live ? (
        fallback
      ) : null}
      {/* Outside the card: deciding the last form removes the buttons, not the email preview. */}
      {lifecycleEmails.dialog}
    </>
  );
}
