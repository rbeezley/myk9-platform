import React from 'react';
import { Link } from 'react-router-dom';
import { MapPin, Pencil, Shield, ShieldAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { HeroBadge } from '@/components/common/DetailHero';
import { badgeStyles } from '@/components/common/heroBadgeStyles';
import { cn } from '@/lib/utils';
import { Club } from '@/types/club-types';
import { getClubInitials } from './utils';
import { CLUB_UNAUTHORIZED_MESSAGE } from '@/features/payments/onlineEntryGate';
import { useClubOfficials } from './useClubOfficials';
import { ClubOfficialsLine } from './ClubOfficialsLine';
import { useClubRegistryNumbers } from '@/hooks/queries/useClubRegistryNumbers';
import { formatClubRegistryNumbers } from '@/utils/clubRegistryNumbers';
import { FollowClubButton } from '@/features/club-follows/FollowClubButton';

interface ClubHeaderProps {
  club: Club;
  onEditPhoto: () => void;
  /** Who may change the logo (the logo is the only branding left, MYK9-3003). */
  canEditBranding?: boolean;
  // MYK9-572: who may authorize (site admin) and the club's state, for the
  // waiting-for-approval badge and notice. isClubAuthorized is undefined while loading.
  // Revoke is in the header Actions menu; approving a waiting club is on Onboarding.
  canAuthorizeClub?: boolean;
  isClubAuthorized?: boolean | undefined;
}

export const ClubHeader: React.FC<ClubHeaderProps> = ({
  club,
  onEditPhoto,
  canEditBranding = false,
  canAuthorizeClub = false,
  isClubAuthorized,
}) => {
  const {
    data: officials,
    isError: officialsError,
    refetch: refetchOfficials,
  } = useClubOfficials(club.id);
  const { data: registryNumbers } = useClubRegistryNumbers(club.id);
  const registryNumbersLabel = formatClubRegistryNumbers(registryNumbers);

  // Standard theme colors always: a saved accent color or cover image is stored but not drawn
  // here (MYK9-3003). The whole logo is the edit target for someone who may change it.
  const logoFace = club.logo ? (
    <img src={club.logo} alt={club.name} className="h-14 w-14 rounded-xl object-cover" />
  ) : (
    <span
      className="flex h-14 w-14 items-center justify-center rounded-xl border border-border bg-muted text-lg font-bold text-muted-foreground"
      aria-hidden={canEditBranding ? undefined : true}
    >
      {getClubInitials(club.name)}
    </span>
  );
  const logo = canEditBranding ? (
    <button
      type="button"
      onClick={onEditPhoto}
      aria-label={club.logo ? 'Change club logo' : 'Add club logo'}
      title={club.logo ? 'Change club logo' : 'Add club logo'}
      className="relative flex-shrink-0 rounded-xl hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
    >
      {logoFace}
      <span
        aria-hidden="true"
        className="absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full border border-border bg-card text-muted-foreground"
      >
        <Pencil className="h-3 w-3" />
      </span>
    </button>
  ) : (
    <div className="flex-shrink-0">{logoFace}</div>
  );

  const location = [club.address?.city, club.address?.state].filter(Boolean).join(', ');
  // Owner decision 6: an optional blank field is hidden, not shown as a dash.
  const facts = [
    ...(location ? [{ label: location, icon: <MapPin className="h-4 w-4" /> }] : []),
    ...(registryNumbersLabel
      ? [{ label: registryNumbersLabel, icon: <Shield className="h-4 w-4" /> }]
      : []),
  ];

  // P2-B: a club's own admin/secretary needs to know WHY publish is blocked just as much as a
  // site admin does. isClubAuthorized arrives only for club staff and site admins (gated in
  // useClubDetailsState, MYK9-1314); outsiders get undefined. Only the Authorize/Revoke MENU
  // items above stay site-admin-only.
  const badges: HeroBadge[] = [
    ...(isClubAuthorized === false
      ? [
          {
            label: 'Waiting for myK9Show approval',
            variant: 'warning' as const,
            icon: <ShieldAlert className="h-3 w-3" />,
            title: CLUB_UNAUTHORIZED_MESSAGE,
            testId: 'club-unauthorized-badge',
          },
        ]
      : []),
  ];

  const details = (
    <>
      {officialsError ? (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive">
          <span>Club officials couldn't load.</span>
          <Button
            type="button"
            variant="outline"
            className="h-11"
            onClick={() => void refetchOfficials()}
          >
            Try again
          </Button>
        </div>
      ) : (
        <ClubOfficialsLine
          adminNames={officials?.adminNames ?? []}
          secretaryNames={officials?.secretaryNames ?? []}
        />
      )}
      {/* MYK9-855: the badge alone only reads on hover (the `title` above),
          which a touch device never shows. Say in visible text what is pending
          and who acts on it next, instead of leaving the requester with a bare
          badge. */}
      {isClubAuthorized === false && (
        <p
          data-testid="club-unauthorized-notice"
          className="max-w-2xl text-sm text-muted-foreground"
        >
          {canAuthorizeClub ? (
            <>
              Waiting for myK9Show approval. Approve this club on{' '}
              <Link to="/admin/onboarding" className="font-medium text-primary underline">
                Onboarding
              </Link>{' '}
              to unlock show publishing and the public club directory.
            </>
          ) : (
            'Waiting for myK9Show approval. A myK9 operator reviews every new club, usually within a day. Meanwhile you can build draft shows and connect the bank account on the Payments tab. Nothing is public until the club is approved. Searching for people and dogs already on myK9Show opens then too.'
          )}
        </p>
      )}
    </>
  );

  return (
    <header className="space-y-3">
      <div className="flex items-start gap-3.5">
        {logo}
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
            <h1
              tabIndex={-1}
              className="break-words rounded-sm text-xl font-bold leading-tight tracking-tight outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 sm:text-2xl"
            >
              {club.name}
            </h1>
            {badges.map(badge => (
              <span
                key={badge.label}
                data-testid={badge.testId}
                title={badge.title}
                className={cn(
                  // On a phone the notice under the facts says the same in full; the pill would
                  // only push the first action down (MYK9-3003).
                  'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-sm font-medium max-sm:hidden',
                  badgeStyles[badge.variant]
                )}
              >
                {badge.icon}
                {badge.label}
              </span>
            ))}
          </div>
          {facts.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-muted-foreground">
              {facts.map(fact => (
                <span key={fact.label} className="flex items-center gap-1.5 text-sm">
                  {fact.icon}
                  {fact.label}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
      <FollowClubButton clubId={club.id} />
      {details}
    </header>
  );
};
