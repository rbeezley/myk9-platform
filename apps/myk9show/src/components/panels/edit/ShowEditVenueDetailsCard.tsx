import { Link } from 'react-router-dom';
import { ExternalLink, MapPin } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { buttonVariants } from '@/components/ui/button';
import { useCanEditClub } from '@/components/clubs/ClubDetails/useCanEditClub';
import { useClubOfficials } from '@/components/clubs/ClubDetails/useClubOfficials';
import { clubVenueDetailsPath } from '@/features/clubs/venueDetailsLink';
import { profileForShow } from '@/features/premium/venueProfileForShow';
import { useClubVenueProfiles } from '@/hooks/queries/useClubVenueProfiles';
import { useIsOnline } from '@/hooks/useNetworkStatus';
import type { ClubVenueProfile } from '@/types/premium-types';
import { cn } from '@/lib/utils';

interface Props {
  clubId: string;
  location: string | null | undefined;
  savedVenueName: string | null | undefined;
}

/** The parts of a saved venue that have something in them, in the order the editor shows them. */
function savedParts(profile: ClubVenueProfile): string[] {
  const parts: Array<[string, boolean]> = [
    ['vet', Boolean(profile.vetClinicName || profile.vetClinicAddress || profile.vetClinicPhone)],
    ['emergency line', Boolean(profile.emergencyLine)],
    ['hospitals', profile.hospitals.length > 0],
    ['hotels', profile.accommodations.length > 0],
    ['campgrounds', profile.campgrounds.length > 0],
    ['directions', Boolean(profile.directions)],
  ];
  return parts.filter(([, has]) => has).map(([label]) => label);
}

/**
 * MYK9-3484: from the show's Premium tab to the club's saved details for this show's location.
 * The link opens a new tab so the unsaved edits in this panel stay.
 */
export function ShowEditVenueDetailsCard({ clubId, location, savedVenueName }: Props) {
  const isOnline = useIsOnline();
  const { data: profiles, isError } = useClubVenueProfiles(clubId);
  const canEditClub = useCanEditClub(clubId);
  const { data: officials } = useClubOfficials(canEditClub ? undefined : clubId);

  // The premium matches on the Location's first line, else the saved venue name.
  const venue = location?.trim().split(/\r?\n/)[0]?.trim() || savedVenueName?.trim() || '';
  // A cached list after a failed refresh, or offline, may be missing what was just added.
  const current = isOnline && !isError ? profiles : undefined;
  const profile = current ? profileForShow(current, { location, venueName: savedVenueName }) : null;
  const parts = profile ? savedParts(profile) : [];

  let status: string;
  if (!venue) {
    status = "Set the show's location on Basic Info to see its venue details here.";
  } else if (!isOnline) {
    status = 'Connect to the internet to check the saved venue details.';
  } else if (isError) {
    status = "Could not check the club's saved venues.";
  } else if (current === undefined) {
    status = 'Checking saved venues…';
  } else if (!profile) {
    status = `Nothing saved for "${venue}". The premium prints the vet and hotels from the club's template.`;
  } else if (parts.length === 0) {
    status = `"${profile.venueName}" is saved with nothing filled in yet.`;
  } else {
    status = `Saved for "${profile.venueName}": ${parts.join(', ')}.`;
  }

  const admins = officials?.adminNames ?? [];

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <MapPin className="h-5 w-5" />
          Venue details
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          Vet, hospitals, hotels, campgrounds and directions. The club saves them per venue and the
          premium prints them.
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm font-medium">{status}</p>
        {canEditClub && !isOnline ? null : canEditClub ? (
          <>
            <Link
              to={clubVenueDetailsPath(clubId)}
              target="_blank"
              className={cn(buttonVariants({ variant: 'outline' }), 'h-11 gap-2')}
            >
              {current === undefined
                ? 'Open venue details'
                : profile
                  ? 'Edit venue details'
                  : 'Add venue details'}
              <ExternalLink className="h-4 w-4" aria-hidden="true" />
            </Link>
            <p className="text-xs text-muted-foreground">
              Opens in a new tab. Regenerate the premium afterward to print the changes.
            </p>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">
            Only a club admin can change these.
            {admins.length > 0 ? ` Ask ${admins.join(' or ')}.` : ''}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
