import { MapPin } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useTodayClock } from '@/pages/MyEntriesPage/modules/useTodayClock';
import { buildVenueMapsUrls } from '@/utils/venueMaps';
import type { Show } from '@/types/show-types';
import type { Trial } from '@/components/trials/types/trial.types';
import { publicVenueLines } from '../../../../../../supabase/functions/_shared/showPublicFacts.ts';
import { daysUntil, entryCloseLine, isBeforeShow, zonesOf } from './showStateCard';

interface ExhibitorStateCardProps {
  show: Show;
  trials: readonly Trial[];
  canEnter: boolean;
}

/**
 * The exhibitor's one short card before a show: how long, when entries close, and the way there.
 * It counts nothing of theirs: check-in, Ringside and results have their own places on this page.
 */
export function ExhibitorStateCard({ show, trials, canEnter }: ExhibitorStateCardProps) {
  const now = useTodayClock();
  const timeZones = zonesOf(trials);
  // Nothing until the trials say which zone to count in.
  if (!isBeforeShow({ ...show, timeZones, now })) return null;

  const title = daysUntil(show.startDate, timeZones, now);
  const closes = entryCloseLine(canEnter, show.entryCloseDate);
  // The same address the public pages print, typed or from the venue columns.
  const venue = publicVenueLines({
    location: show.location,
    venue_name: show.venueName,
    address: show.address,
    city: show.city,
    state: show.state,
    zip_code: show.zipCode,
  }).join(', ');
  const directions = venue ? buildVenueMapsUrls(venue).directionsUrl : null;
  return (
    <section
      aria-label="Your show"
      data-testid="show-state-card"
      className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/20 bg-primary/5 px-4 py-3"
    >
      <div className="min-w-0">
        {title && <p className="text-lg font-semibold text-foreground">{title}</p>}
        {closes && <p className="text-sm text-muted-foreground">{closes}</p>}
      </div>
      {directions && (
        <Button asChild variant="outline" size="touch">
          <a href={directions} target="_blank" rel="noreferrer">
            <MapPin aria-hidden="true" className="h-4 w-4" />
            Directions
          </a>
        </Button>
      )}
    </section>
  );
}
