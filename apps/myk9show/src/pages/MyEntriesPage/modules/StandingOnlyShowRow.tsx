/**
 * A row for a show where the exhibitor's dogs only wait for a place or are in a random draw
 * (MYK9-3433 step 5): no entry row exists for it (MYK9-417), so it has no money, status line or dog
 * cards. It opens in place like every other row, to its places, draw entries and the show's page.
 *
 * @module MyEntriesPage/modules/StandingOnlyShowRow
 */

import { Collapsible, CollapsibleContent } from '@/components/ui/collapsible';
import { MyShowRowLinks } from './MyShowRowLinks';
import { MyShowRowTrigger } from './MyShowRowTrigger';
import { formatShowHeaderDateRange } from './myShowHeaderFormat';
import type { WaitlistActions } from './useWaitlistActions';
import { ShowStandings } from './ShowStandings';
import { standingNotes, type StandingShow } from './standingShows';

interface StandingOnlyShowRowProps {
  show: StandingShow;
  waitlistActions: WaitlistActions | undefined;
  exhibitorId: string | undefined;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function StandingOnlyShowRow({
  show,
  waitlistActions,
  exhibitorId,
  open,
  onOpenChange,
}: StandingOnlyShowRowProps) {
  // A key can be a show name; an id with a space would split aria-labelledby in two.
  const nameId = `waitlist-show-${show.key.replace(/[^A-Za-z0-9_-]/g, '-')}`;
  const dogs = [...new Set([...show.places, ...show.drawLines].map(item => item.dogName))].map(
    dogName => ({ dogName })
  );
  return (
    <section aria-labelledby={nameId} data-testid="standing-only-show-row">
      <Collapsible open={open} onOpenChange={onOpenChange}>
        <MyShowRowTrigger
          group={{
            showId: show.showId ?? '',
            showName: show.showName,
            showDate: show.showDate,
            showEndDate: show.showEndDate,
            dogs,
          }}
          nameId={nameId}
          countdown={null}
          dateRange={formatShowHeaderDateRange(show.showDate, show.showEndDate)}
          placeLabel=""
          notes={standingNotes(show, waitlistActions?.now ?? new Date())}
        />
        <CollapsibleContent className="text-base">
          <div className="space-y-4 pt-2">
            <MyShowRowLinks
              actionsMenu={null}
              showName={show.showName}
              showPageHref={show.showId ? `/shows/${show.showId}` : null}
              street=""
              directionsUrl={null}
              mapAddress=""
            />
            <ShowStandings
              show={show}
              waitlistActions={waitlistActions}
              exhibitorId={exhibitorId}
            />
          </div>
        </CollapsibleContent>
      </Collapsible>
    </section>
  );
}
