import { ListOrdered } from 'lucide-react';
import { PanelSection } from './sections/PanelSections';
import { WaitListSettingsCard } from '@/components/shows/WaitListSettingsCard';

interface ShowEditWaitlistTabProps {
  /** Undefined while the show is unsaved: the card persists itself and needs a saved show. */
  showId: string | undefined;
  /** Whether this section has been reached (it never turns false again): the card mounts then. */
  isActive: boolean;
}

/**
 * How entries are accepted (first received or random draw), waitlists, judge daily capacity and
 * the mail-in reservation (MYK9-3185). This is the one place after creation; the Waitlist page
 * links here. The card saves itself with its own Save, so nothing here joins the Edit form's
 * dirty state.
 */
export function ShowEditWaitlistTab({ showId, isActive }: ShowEditWaitlistTabProps) {
  return (
    <PanelSection section="waitlist" aria-label="Waitlist & draw">
      {!isActive ? null : showId ? (
        <>
          <p className="text-sm text-muted-foreground">
            This card saves on its own with its Save button; you do not need to press Save for the
            show.
          </p>
          <WaitListSettingsCard key={showId} showId={showId} />
        </>
      ) : (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <ListOrdered className="h-4 w-4" aria-hidden="true" />
          Save the show first to set how entries are accepted and its waitlist.
        </p>
      )}
    </PanelSection>
  );
}
