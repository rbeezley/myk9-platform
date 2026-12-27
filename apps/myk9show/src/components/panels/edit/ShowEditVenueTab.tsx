import { MapPin } from 'lucide-react';
import { PanelSection } from './sections/PanelSections';
import { ShowUsesSwitches } from './ShowUsesSwitches';
import { ShowSettingsCards } from '@/components/shows/ShowDetails/ShowSettingsCards';

interface ShowEditVenueTabProps {
  /** Undefined while the show is unsaved: the cards persist themselves and need a saved show. */
  showId: string | undefined;
  /** The saved status; refund-all appears only once it is `cancelled` (MYK9-1296). */
  showStatus: string;
  /** Whether this section has been reached (it never turns false again): the cards mount then. */
  isActive: boolean;
}

/**
 * The "This show uses…" switches, venue pin, Wi-Fi, withdrawal policy and (cancelled shows only) refund-all. Each card saves
 * itself, so nothing here joins the Edit form's dirty state or its Save button.
 */
export function ShowEditVenueTab({ showId, showStatus, isActive }: ShowEditVenueTabProps) {
  return (
    <PanelSection section="venue" aria-label="Venue & policies">
      {!isActive ? null : showId ? (
        <>
          <ShowUsesSwitches showId={showId} />
          <p className="text-sm text-muted-foreground">
            These cards and switches save on their own; you do not need to press Save for the show.
          </p>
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
