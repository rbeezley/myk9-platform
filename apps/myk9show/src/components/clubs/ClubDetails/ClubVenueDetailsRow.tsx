import { MapPin } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useIsOnline } from '@/hooks/useNetworkStatus';

interface Props {
  onOpen: () => void;
}

/** MYK9-3484: the visible way in to the saved venues, for someone who can edit the club. */
export function ClubVenueDetailsRow({ onOpen }: Props) {
  const isOnline = useIsOnline();

  return (
    <section
      aria-label="Venue details"
      className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card px-4 py-3"
    >
      <MapPin className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
      <div className="min-w-0 flex-1 basis-56">
        <h2 className="text-sm font-semibold">Venue details</h2>
        <p className="text-sm text-muted-foreground">
          Vet, hospitals, hotels, campgrounds, places to eat and directions for your show premiums.
          {isOnline ? '' : ' Connect to the internet to open them.'}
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
