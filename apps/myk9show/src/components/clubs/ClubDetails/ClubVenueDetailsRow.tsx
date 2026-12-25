import { MapPin } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useClubVenueProfiles } from '@/hooks/queries/useClubVenueProfiles';

interface Props {
  clubId: string;
  onOpen: () => void;
}

/** MYK9-3484: the visible way in to the saved venues, for someone who can edit the club. */
export function ClubVenueDetailsRow({ clubId, onOpen }: Props) {
  const { data: profiles } = useClubVenueProfiles(clubId);
  // No count until the read answers: loading and failed are not "none".
  const saved =
    profiles === undefined
      ? ''
      : profiles.length === 0
        ? 'No venues saved yet.'
        : `${profiles.length} ${profiles.length === 1 ? 'venue' : 'venues'} saved.`;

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
      <Button type="button" variant="outline" className="h-11" onClick={onOpen}>
        Open venue details
      </Button>
    </section>
  );
}
