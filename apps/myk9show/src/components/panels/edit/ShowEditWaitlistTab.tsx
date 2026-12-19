import { useState } from 'react';
import { ListOrdered } from 'lucide-react';
import { TabsContent } from '@/components/ui/tabs';
import { WaitListSettingsCard } from '@/components/shows/WaitListSettingsCard';

interface ShowEditWaitlistTabProps {
  /** Undefined while the show is unsaved: the card persists itself and needs a saved show. */
  showId: string | undefined;
  /** Whether this tab is showing; the card mounts on first visit and then stays mounted. */
  isActive: boolean;
}

/**
 * How entries are accepted (first received or random draw), waitlists, judge daily capacity and
 * the mail-in reservation (MYK9-3185). This is the one place after creation; the Waitlist page
 * links here. The card saves itself with its own Save, so nothing here joins the Edit form's
 * dirty state.
 */
export function ShowEditWaitlistTab({ showId, isActive }: ShowEditWaitlistTabProps) {
  // Mounted on first visit (the card reads on mount) and kept mounted afterwards, so an unsaved
  // draft survives a trip to another tab.
  const [visited, setVisited] = useState(isActive);
  if (isActive && !visited) setVisited(true);
  return (
    <TabsContent
      value="waitlist"
      keepMounted
      className="space-y-6 animate-in slide-in-from-bottom-2 duration-300 ease-out"
    >
      {!visited ? null : showId ? (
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
    </TabsContent>
  );
}
