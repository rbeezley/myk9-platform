/**
 * An upcoming row for a show where the exhibitor's dogs only wait for a place (MYK9-3433 step 5):
 * no entry row exists for it (MYK9-417), so it has no money, status line or dog cards. It opens in
 * place like every other upcoming row, to its wait-list places and the show's page.
 *
 * @module MyEntriesPage/modules/WaitlistOnlyShowRow
 */

import { Collapsible, CollapsibleContent } from '@/components/ui/collapsible';
import { MyShowRowLinks } from './MyShowRowLinks';
import { MyShowRowTrigger } from './MyShowRowTrigger';
import { formatShowHeaderDateRange } from './myShowHeaderFormat';
import type { WaitlistActions } from './useWaitlistActions';
import { WaitlistPlaces } from './WaitlistPlaces';
import { waitlistRowNote, type WaitlistShow } from './waitlistShowPlaces';

interface WaitlistOnlyShowRowProps {
  show: WaitlistShow;
  actions: WaitlistActions;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function WaitlistOnlyShowRow({
  show,
  actions,
  open,
  onOpenChange,
}: WaitlistOnlyShowRowProps) {
  // A key can be a show name; an id with a space would split aria-labelledby in two.
  const nameId = `waitlist-show-${show.key.replace(/[^A-Za-z0-9_-]/g, '-')}`;
  const dogs = [...new Set(show.places.map(place => place.dogName))].map(dogName => ({ dogName }));
  return (
    <section aria-labelledby={nameId} data-testid="waitlist-only-show-row">
      <Collapsible open={open} onOpenChange={onOpenChange}>
        <MyShowRowTrigger
          group={{
            showName: show.showName,
            showDate: show.showDate,
            showEndDate: show.showEndDate,
            dogs,
          }}
          nameId={nameId}
          countdown={null}
          dateRange={formatShowHeaderDateRange(show.showDate, show.showEndDate)}
          placeLabel=""
          note={waitlistRowNote(show.places, actions.now)}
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
            <WaitlistPlaces places={show.places} actions={actions} />
          </div>
        </CollapsibleContent>
      </Collapsible>
    </section>
  );
}
