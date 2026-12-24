import { Eye, HandHeart, ListChecks, Plus } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { RowActionMenu, type RowAction } from '@/components/ui/RowActionMenu';
import { useAuthContext } from '@/hooks/useAuthContext';
import {
  VOLUNTEER_OFFER_COPY,
  isOfferHasJobsError,
  useVolunteerOfferActions,
  useVolunteerOfferStatus,
} from '@/hooks/queries/useVolunteerOffer';

interface ExhibitorHeaderMenuProps {
  showId: string;
  showName: string;
  /** Present when the show has classes. */
  onSeeClasses?: (() => void) | undefined;
  /** Present for someone with an entry: "Add entry" while entries are open, else "View entry". */
  entry?: { label: 'Add entry' | 'View entry'; onSelect: () => void } | undefined;
  /** The show still takes volunteer offers (MYK9-2331). */
  offersVolunteering: boolean;
}

/**
 * Where this person stands on volunteering. `undefined` while the session or the server has not
 * answered, so nothing is offered that could be wrong; a signed-out visitor is 'none'.
 */
function useVolunteerStanding(showId: string, enabled: boolean) {
  const { user, loading } = useAuthContext();
  const signedIn = Boolean(user) && user?.is_anonymous !== true;
  const status = useVolunteerOfferStatus(showId, signedIn && enabled);
  const current = signedIn ? status.data : loading ? undefined : ('none' as const);
  return { signedIn, current };
}

/**
 * MYK9-3462 (owner, 2026-12-23): the exhibitor header's secondary actions behind one menu in the
 * upper right, like the secretary's. "Enter This Show" stays a button beside it.
 */
export function ExhibitorHeaderMenu({
  showId,
  showName,
  onSeeClasses,
  entry,
  offersVolunteering,
}: ExhibitorHeaderMenuProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const { signedIn, current } = useVolunteerStanding(showId, offersVolunteering);
  const { offer, withdraw } = useVolunteerOfferActions(showId);

  const actions: RowAction[] = [
    {
      id: 'entry',
      label: entry?.label ?? '',
      icon: entry?.label === 'Add entry' ? <Plus /> : <Eye />,
      hidden: !entry,
      onSelect: () => entry?.onSelect(),
    },
    {
      id: 'classes',
      label: 'See classes',
      icon: <ListChecks />,
      hidden: !onSeeClasses,
      onSelect: () => onSeeClasses?.(),
    },
    {
      id: 'volunteer',
      label: 'Volunteer at this show',
      icon: <HandHeart />,
      hidden: !offersVolunteering || current !== 'none',
      disabled: offer.isPending,
      onSelect: () => {
        if (!signedIn) {
          const returnTo = encodeURIComponent(`${location.pathname}${location.search}`);
          navigate(`/sign-in?returnTo=${returnTo}`);
          return;
        }
        offer.mutate(undefined, {
          onError: () => toast.error(VOLUNTEER_OFFER_COPY.offerFailed),
        });
      },
    },
    {
      id: 'volunteer-withdraw',
      label: 'Take back my offer',
      icon: <HandHeart />,
      hidden: !offersVolunteering || current !== 'offered',
      disabled: withdraw.isPending,
      onSelect: () =>
        withdraw.mutate(undefined, {
          onError: error =>
            toast.error(
              isOfferHasJobsError(error)
                ? VOLUNTEER_OFFER_COPY.hasJobs
                : VOLUNTEER_OFFER_COPY.withdrawFailed
            ),
        }),
    },
  ];

  if (actions.every(action => action.hidden)) return null;
  return (
    <div className="ml-auto shrink-0" data-testid="show-heading-menu">
      <RowActionMenu
        actions={actions}
        size="touch"
        contentClassName="w-60"
        label={`Show actions for ${showName}`}
      />
    </div>
  );
}

/** Where the person stands on volunteering, in words; the actions are in the menu. */
export function VolunteerOfferNote({ showId }: { showId: string }) {
  const { current } = useVolunteerStanding(showId, true);
  if (current !== 'offered' && current !== 'listed') return null;
  return (
    <p className="mt-2 text-sm text-muted-foreground">
      {current === 'offered'
        ? 'You offered to volunteer. The secretary will be in touch.'
        : "You are on this show's volunteer list. Ask the secretary to change that."}
    </p>
  );
}
