import { MapPin } from 'lucide-react';
import { PanelSection } from './sections/PanelSections';
import { ShowUsesSwitches } from './ShowUsesSwitches';
import { ShowSettingsCards } from '@/components/shows/ShowDetails/ShowSettingsCards';

interface ShowEditVenueTabProps {
  /** Undefined while the show is unsaved: the cards write to a saved show. */
  showId: string | undefined;
  /** The saved status; refund-all appears only once it is `cancelled` (MYK9-1296). */
  showStatus: string;
}

/**
 * The "This show uses…" switches, venue pin, Wi-Fi, withdrawal policy and (cancelled shows only)
 * refund-all. Each card stages its changes for the panel's Save Changes (MYK9-3697).
 */
export function ShowEditVenueTab({ showId, showStatus }: ShowEditVenueTabProps) {
  return (
    <PanelSection section="venue" aria-label="Venue, rules & features">
      {showId ? (
        <>
          <ShowUsesSwitches showId={showId} />
          <ShowSettingsCards showId={showId} showStatus={showStatus} />
        </>
      ) : (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <MapPin className="h-4 w-4" aria-hidden="true" />
          Save the show first to set its venue and policies.
        </p>
      )}
    </PanelSection>
  );
}
