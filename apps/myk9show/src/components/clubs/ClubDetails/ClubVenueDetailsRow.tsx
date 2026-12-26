import { MapPin } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useClubVenueProfiles } from '@/hooks/queries/useClubVenueProfiles';
import { useIsOnline } from '@/hooks/useNetworkStatus';

interface Props {
  clubId: string;
  onOpen: () => void;
}

/** MYK9-3484: the visible way in to the saved venues, for someone who can edit the club. */
export function ClubVenueDetailsRow({ clubId, onOpen }: Props) {
  const isOnline = useIsOnline();
  const { data: profiles, isError } = useClubVenueProfiles(clubId);
  // No count unless the read answered just now: offline, loading and failed are not "none".
  let saved = '';
  if (!isOnline) saved = 'Connect to the internet to open them.';
  else if (isError) saved = 'Could not check the saved venues.';
  else if (profiles?.length === 0) saved = 'No venues saved yet.';
  else if (profiles)
    saved = `${profiles.length} ${profiles.length === 1 ? 'venue' : 'venues'} saved.`;

  return (
    <section
      aria-label="Venue details"
      className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card px-4 py-3"
    >
      <MapPin className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
      <div className="min-w-0 flex-1 basis-56">
        <h2 className="text-sm font-semibold">Venue details</h2>
        <p className="text-sm text-muted-foreground">
          Vet, hospitals, hotels, campgrounds and directions for your show premiums. {saved}
        </p>
      </div>
      <Button
        type="button"
        variant="outline"
        className="h-11"
        disabled={!isOnline}
        onClick={onOpen}
      >
        Open venue details
      </Button>
    </section>
  );
}
