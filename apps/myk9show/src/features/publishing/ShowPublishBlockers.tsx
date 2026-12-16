import { useQuery } from '@tanstack/react-query';
import {
  clubPaymentsHref,
  useCanOpenClubPayments,
} from '@/features/payments/useCanOpenClubPayments';
import { getShowEntryDatesHref, getShowOwnPremiumHref } from '@/components/shows/showEditRoutes';
import { useShowStore } from '@/store/showStore';
import { waitListSettingsQueryOptions } from '@/components/shows/waitListSettingsQuery';
import { drawWindowProblem } from '@/features/_shared/drawWindowMinimum';
import { PublishBlockersList, type PublishBlockerFix } from './PublishBlockersList';
import { entryWindowPublishError } from '@/features/payments/onlineEntryGate';
import type { PublishBlocker } from './publishBlockers';
import { usePublishBlockers } from './usePublishBlockers';
import { useClubAdminEmail } from './useClubAdminEmail';

interface ShowPublishBlockersProps {
  showId: string;
  /** Falls back to the show in the store, which the wizard fills in on create. */
  clubId?: string | undefined;
  /** The show's status; falls back to the store's. The list is only for a draft. */
  status?: string | undefined;
  /** Inside an edit wizard: the entry-date lines jump to its Show Details step instead of leaving. */
  onEditEntryDates?: (() => void) | undefined;
  /** Inside an edit wizard: the draft's entry dates, which may already fix what the saved row lacks. */
  draftEntryDates?:
    | {
        open: string | null | undefined;
        close: string | null | undefined;
        /** `HH:MM` as picked (MYK9-2679). */
        openTime?: string | undefined;
        closeTime?: string | undefined;
        /** The show's zone, when known (the order check resolves the window in it). */
        timezone?: string | undefined;
      }
    | undefined;
}

/** A saved show's list, read from the server, with each line linked to where it is fixed. */
export function ShowPublishBlockers({
  showId,
  clubId,
  status,
  onEditEntryDates,
  draftEntryDates,
}: ShowPublishBlockersProps) {
  const stored = useShowStore(state => state.shows.find(s => s.id === showId));
  const resolvedClubId = clubId ?? stored?.clubId;
  // Only a draft has anything to publish: a public show has no list, a cancelled one is not
  // publishable, and neither asks the server.
  const isDraft = (status ?? stored?.status) === 'draft';
  const state = usePublishBlockers(showId, isDraft);
  const canOpenPayments = useCanOpenClubPayments(resolvedClubId);

  // MYK9-3070: the draw line is judged on the draft's dates against the show's stored draw period end.
  const hasDrawWindowLine = state.blockers.some(blocker => blocker.key === 'draw_window_too_short');
  const drawPeriod = useQuery({
    ...waitListSettingsQueryOptions(showId),
    enabled: hasDrawWindowLine && !!draftEntryDates,
  }).data?.drawPeriod;

  const waitsOnClubAdminPayouts = state.blockers.some(
    blocker => blocker.key === 'payouts_not_enabled' && blocker.waitingOn === 'club_admin'
  );
  const clubAdminEmail = useClubAdminEmail(
    showId,
    resolvedClubId,
    isDraft && waitsOnClubAdminPayouts && !canOpenPayments
  );

  const fixFor = (blocker: PublishBlocker): PublishBlockerFix | undefined => {
    switch (blocker.key) {
      case 'club_not_approved':
        // Waits on myK9Show: there is nothing for the secretary to fix, so no link.
        return undefined;
      case 'payouts_not_enabled':
        return resolvedClubId && canOpenPayments
          ? { href: clubPaymentsHref(resolvedClubId) }
          : undefined;
      case 'premium_not_published':
        return { href: getShowOwnPremiumHref(showId) };
      case 'entry_dates_missing':
      case 'entry_dates_out_of_order':
        // The list reads the saved row; the draft may already hold valid dates (MYK9-2205).
        if (
          draftEntryDates &&
          !entryWindowPublishError(
            draftEntryDates.open,
            draftEntryDates.close,
            draftEntryDates.openTime,
            draftEntryDates.closeTime,
            draftEntryDates.timezone
          )
        )
          return { fixedInDraft: true };
        return onEditEntryDates
          ? { onFix: onEditEntryDates }
          : { href: getShowEntryDatesHref(showId) };
      case 'draw_window_too_short':
        // MYK9-3070: the saved row is short; the draft may already hold dates that satisfy the rule.
        if (
          draftEntryDates?.open &&
          draftEntryDates.close &&
          drawPeriod &&
          !drawWindowProblem({
            entryOpenDate: draftEntryDates.open,
            entryOpenTime: draftEntryDates.openTime,
            entryCloseDate: draftEntryDates.close,
            entryCloseTime: draftEntryDates.closeTime,
            drawCloseDate: drawPeriod.closeDate,
            drawCloseTime: drawPeriod.closeTime,
          })
        )
          return { fixedInDraft: true };
        return onEditEntryDates
          ? { onFix: onEditEntryDates }
          : { href: getShowEntryDatesHref(showId) };
      default:
        return undefined;
    }
  };

  if (!isDraft) return null;
  return (
    <PublishBlockersList
      state={state}
      fixFor={fixFor}
      viewerIsClubAdmin={canOpenPayments}
      clubAdminEmail={clubAdminEmail}
    />
  );
}
