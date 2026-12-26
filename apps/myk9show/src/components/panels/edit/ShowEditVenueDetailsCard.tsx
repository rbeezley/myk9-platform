import { Link } from 'react-router-dom';
import { ExternalLink, MapPin } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { buttonVariants } from '@/components/ui/button';
import { useCanEditClub } from '@/components/clubs/ClubDetails/useCanEditClub';
import { useClubOfficials } from '@/components/clubs/ClubDetails/useClubOfficials';
import { clubVenueDetailsPath } from '@/features/clubs/venueDetailsLink';
import { useIsOnline } from '@/hooks/useNetworkStatus';
import { cn } from '@/lib/utils';

/**
 * MYK9-3484: from the show's Premium tab to the club's saved venue details.
 * The link opens a new tab so the unsaved edits in this panel stay. It says nothing about what is
 * saved: the premium matches on the saved show, which this unsaved form can differ from.
 */
export function ShowEditVenueDetailsCard({ clubId }: { clubId: string }) {
  const isOnline = useIsOnline();
  const canEditClub = useCanEditClub(clubId);
  const { data: officials } = useClubOfficials(canEditClub ? undefined : clubId);
  const admins = officials?.adminNames ?? [];

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <MapPin className="h-5 w-5" />
          Venue details
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          Vet, hospitals, hotels, campgrounds, places to eat and directions. The club saves them per
          venue and the premium prints them.
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        {canEditClub && !isOnline ? (
          <p className="text-sm text-muted-foreground">Connect to the internet to open them.</p>
        ) : canEditClub ? (
          <>
            <Link
              to={clubVenueDetailsPath(clubId)}
              target="_blank"
              className={cn(buttonVariants({ variant: 'outline' }), 'h-11 gap-2')}
            >
              Open venue details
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
