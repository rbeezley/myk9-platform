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
import { STATUS_UNDO_WINDOW_MS } from '@/lib/undoToast';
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
      void decided.onBulkStatusChange(ids, STATUS_FOR[id]);
    },
    [decided]
  );

  const ready = loadedEntriesShowId === showId && !isLoading && !loadError;

  // The dashboard's own count is a separate read. Re-read it once the decisions have settled: after
  // the Undo toast's window, and not while a decision-email preview is open (the item may leave the
  // strip when the count reaches zero, and the preview lives in this component). An Undo changes the
  // waiting count again, so it restarts the wait.
  const queryClient = useQueryClient();
  const refreshPendingCount = useCallback(
    () => queryClient.invalidateQueries({ queryKey: [PENDING_ENTRIES_KEY] }),
    [queryClient]
  );
  const dialogOpen = Boolean(lifecycleEmails.dialog);
  const countChanged = useRef(false);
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
  const { changes } = seen;
  useEffect(() => {
    if (changes > 0) countChanged.current = true;
  }, [changes]);
  useEffect(() => {
    if (changes === 0 || dialogOpen) return;
    const timer = setTimeout(() => {
      countChanged.current = false;
      void refreshPendingCount();
    }, STATUS_UNDO_WINDOW_MS + 500);
    return () => clearTimeout(timer);
  }, [changes, dialogOpen, refreshPendingCount]);
  const refreshRef = useRef(refreshPendingCount);
  useEffect(() => {
    refreshRef.current = refreshPendingCount;
  }, [refreshPendingCount]);
  // Leaving the page (or the item leaving the strip) must not leave a change unread.
  useEffect(
    () => () => {
      if (countChanged.current) void refreshRef.current();
    },
    []
  );

  const showCard = ready && !isShowClosed && model.next !== null;
  return (
    <>
      {showCard ? (
        <ReviewEntriesCard
          showName={showName}
          model={model}
          openHref={getEntryManagementHref({ showId, attention: 'pending', mode: 'review' })}
          offline={!online}
          busy={actions.isProcessing}
          onChoose={onChoose}
        />
      ) : (
        fallback
      )}
      {/* Outside the card: accepting the last form removes the card, not the email preview. */}
      {lifecycleEmails.dialog}
    </>
  );
}
