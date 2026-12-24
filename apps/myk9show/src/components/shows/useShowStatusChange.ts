import { useState } from 'react';
import { drawWindowRefusalMessage } from '@/features/_shared/drawWindowMinimum';
import { useIsOnline } from '@/hooks/useNetworkStatus';
import { toast } from 'sonner';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { drawStateKey } from './drawState';
import { useUpdateShowMutation } from '@/hooks/queries/useShowsDatabase';
import {
  showPublishBlockersQueryKey,
  usePublishBlockers,
  type PublishBlockersState,
} from '@/features/publishing/usePublishBlockers';
import {
  CLUB_PAYMENTS_LINK_LABEL,
  clubPaymentsHref,
  useCanOpenClubPayments,
} from '@/features/payments/useCanOpenClubPayments';
import {
  becomesPublic,
  isPublishGateDbError,
  isPayoutsRefusalMessage,
  publishGateDbErrorMessage,
  CLUB_REQUIRED_MESSAGE,
  PUBLISH_GATE_ERRCODE_UNAUTHORIZED,
  PUBLISH_GATE_ERRCODE_ENTRY_WINDOW,
} from '@/features/payments/onlineEntryGate';
import { getShowEditHref } from '@/components/shows/showEditRoutes';
import { SHOW_ADMIN_COPY } from '@/components/shows/showAdminErrorCopy';

export const SHOW_TRANSITIONS: Record<string, { label: string; next: string }[]> = {
  draft: [{ label: 'Publish show to exhibitors', next: 'published' }],
  published: [{ label: 'Move to Draft', next: 'draft' }],
  upcoming: [{ label: 'Publish show to exhibitors', next: 'published' }],
  in_progress: [{ label: 'Publish show to exhibitors', next: 'published' }],
  completed: [],
  cancelled: [],
};

/**
 * How the one status change on offer reads as a single button or menu item (MYK9-3190, S25): the
 * header's status line and the show heading's menu (MYK9-3284) word it the same way and hold it
 * back for the same reasons. `failedCheck` asks the caller to say the blocker list could not be read.
 */
export function describeStatusChange(
  status: string,
  next: string,
  { online, blockers }: { online: boolean; blockers: PublishBlockersState }
): { label: string; disabled: boolean; failedCheck: boolean } {
  const publishes = becomesPublic(status, next);
  const checking = publishes && blockers.state === 'checking';
  const blocked = publishes && blockers.state === 'ready' && blockers.blockers.length > 0;
  const offline = publishes && !online;
  const label = offline
    ? 'Reconnect to publish.'
    : checking
      ? 'Checking what blocks publishing…'
      : blocked
        ? 'See what blocks publishing'
        : next === 'published'
          ? 'Publish show'
          : 'Hide show from exhibitors';
  return {
    label,
    disabled: offline || checking,
    failedCheck: publishes && blockers.state === 'failed',
  };
}

/**
 * The one way a show's status changes from the app (MYK9-3190 pulled it out of ShowStatusPill so
 * the status line's button and the Entry status card publish through the same checks and the same
 * refusal messages). Nothing here predicts the server's publish gate; it only reads and shows it.
 */
export function useShowStatusChange({
  showId,
  status,
  clubId,
  onSeeBlockers,
}: {
  showId: string;
  status: string;
  /** Publishing requires the club's Stripe payouts. Omitting this does NOT skip the gate. */
  clubId?: string | undefined;
  /** Opens the "Before you can publish" list when something blocks. */
  onSeeBlockers?: (() => void) | undefined;
}) {
  const { mutateAsync, isPending } = useUpdateShowMutation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const transitions = SHOW_TRANSITIONS[status] ?? [];
  // MYK9-2198: the server's list of what blocks publishing is the one answer. It is read only
  // while this pill offers a publish, and is empty for a show that is already public.
  const canPublish = transitions.some(({ next }) => becomesPublic(status, next));
  const online = useIsOnline();
  // Asked only for a draft: a show that is already public has no list.
  const blockers = usePublishBlockers(showId, canPublish && status === 'draft');
  // The entry dates live on the Edit panel's Basic Info tab.
  const setEntryWindowAction = {
    label: 'Set entry window',
    onClick: () => navigate(getShowEditHref(showId)),
  };

  // Only someone who can open the club's Payments tab is sent there; others read the reason.
  const canOpenPayments = useCanOpenClubPayments(clubId);
  const paymentsOptions = canOpenPayments
    ? {
        action: {
          label: CLUB_PAYMENTS_LINK_LABEL,
          onClick: () => navigate(clubId ? clubPaymentsHref(clubId) : '/clubs'),
        },
      }
    : undefined;

  // Hiding is always asked about first: this device cannot say that nobody has entered
  // (MYK9-3434).
  const [confirmingHide, setConfirmingHide] = useState(false);

  async function handleTransition(next: string) {
    if (next === 'draft') {
      setConfirmingHide(true);
      return;
    }
    await applyTransition(next);
  }

  async function applyTransition(next: string) {
    // Already-published shows are unaffected (the gate only fires on a transition INTO
    // 'published' from a different status; this pill can publish only from draft, upcoming, or
    // in_progress, per MYK9-579 round 6). Nothing here predicts the gate: the show's "Before you
    // can publish" list (MYK9-2198, from the server) shows what blocks, and
    // enforce_show_publish_gate() decides, with its refusal text shown in the catch block.
    // MYK9-979: the gate runs on any move that makes the show publicly
    // visible (becomesPublic), the same transition the DB triggers check.
    if (becomesPublic(status, next)) {
      if (!online) {
        toast.error('Reconnect to publish.');
        return;
      }
      if (!clubId) {
        // Fail CLOSED, not open: a missing clubId is either a wiring bug
        // (lost in the #615 merge once already) or a genuinely clubless show
        // — and the payout cron cannot pay out a show with no club, so its
        // entry fees would collect with nowhere to go.
        toast.error(CLUB_REQUIRED_MESSAGE);
        return;
      }
      // Something blocks: show the list instead of attempting a publish that will be refused.
      // A list that failed while online falls through to the attempt, whose refusal
      // text is the backstop.
      if (blockers.state === 'ready' && blockers.blockers.length > 0 && onSeeBlockers) {
        onSeeBlockers();
        return;
      }
    }

    try {
      await mutateAsync({ id: showId, updates: { status: next } });
      // MYK9-3423: only a published show is reminded about its draw.
      void queryClient.invalidateQueries({ queryKey: drawStateKey(showId) });
      toast.success(
        next === 'published'
          ? 'Show published. Exhibitors can now see it.'
          : 'Show moved to draft. It has left Find Shows.'
      );
    } catch (error) {
      // Backstop: the client-side checks above already cover the common
      // case, but a stale cache or a race can still reach the DB trigger
      // (enforce_show_publish_gate, MYK9-579). Its refusal text IS the
      // friendly copy, so surface it instead of the generic fallback.
      if (isPublishGateDbError(error)) {
        const message = publishGateDbErrorMessage(error) ?? SHOW_ADMIN_COPY.statusChangeFailed;
        const code = (error as { code?: string }).code;
        if (code === PUBLISH_GATE_ERRCODE_ENTRY_WINDOW) {
          toast.error(message, { action: setEntryWindowAction });
          return;
        }
        // The payments link only makes sense for the payouts refusal. The missing-club
        // refusal shares MK003 but needs "assign a club", not a trip to the payments page;
        // MK004 (club not authorized) has no Stripe setup to send the admin to either.
        if (message === CLUB_REQUIRED_MESSAGE || code === PUBLISH_GATE_ERRCODE_UNAUTHORIZED) {
          toast.error(message);
        } else {
          if (isPayoutsRefusalMessage(message)) {
            toast.error(message, paymentsOptions);
          } else {
            // Another refusal (for example "a published show always takes online entries").
            toast.error(message);
          }
        }
        return;
      }
      // MYK9-3070: a random-draw show whose entries are open under 7 days before the draw.
      toast.error(drawWindowRefusalMessage(error) ?? SHOW_ADMIN_COPY.statusChangeFailed);
    }
  }

  return {
    transitions,
    canPublish,
    online,
    blockers,
    isPending,
    handleTransition,
    hideConfirm: {
      open: confirmingHide,
      onCancel: () => setConfirmingHide(false),
      onConfirm: () => {
        setConfirmingHide(false);
        void applyTransition('draft');
      },
    },
    refreshBlockers: () =>
      void queryClient.invalidateQueries({ queryKey: showPublishBlockersQueryKey(showId) }),
  };
}
