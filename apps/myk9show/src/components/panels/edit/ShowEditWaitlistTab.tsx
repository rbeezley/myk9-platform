import { ListOrdered } from 'lucide-react';
import { PanelSection } from './sections/PanelSections';
import {
  WaitListSettingsCard,
  type DraftEntryWindow,
} from '@/components/shows/WaitListSettingsCard';

interface ShowEditWaitlistTabProps {
  /** Undefined while the show is unsaved: the card writes to a saved show. */
  showId: string | undefined;
  /** Entry dates changed above and not saved yet. */
  draftWindow?: DraftEntryWindow | undefined;
}

/**
 * How entries are accepted (first received or random draw), waitlists, judge daily capacity and
 * the mail-in reservation (MYK9-3185). This is the one place after creation; the Waitlist page
 * links here. The card stages its changes for the panel's Save Changes (MYK9-3697).
 */
export function ShowEditWaitlistTab({ showId, draftWindow }: ShowEditWaitlistTabProps) {
  return (
    <PanelSection section="waitlist" aria-label="Waitlist & draw">
      {showId ? (
        <WaitListSettingsCard key={showId} showId={showId} draftWindow={draftWindow} />
      ) : (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <ListOrdered className="h-4 w-4" aria-hidden="true" />
          Save the show first to set how entries are accepted and its waitlist.
        </p>
      )}
    </PanelSection>
  );
}
