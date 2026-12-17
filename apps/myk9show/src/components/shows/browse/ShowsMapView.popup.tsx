import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import type { ShowMarkerStatus } from '@/features/maps/markerStatus';
import { formatShowDateRange } from '@/lib/format/dates';
import { useEntryDogLink } from '@/features/registration/entryDogContext';
import { STATUS_META, type LocatedShow } from './ShowsMapView.helpers';
import { formatFee } from '@/utils/format';
import { showEntryWindow } from '@/features/_shared/landing/entryWindowContext';
import { listedEntryFee } from '@/components/shows/overview/quickInfoLabels';

export function StatusDot({ status, className }: { status: ShowMarkerStatus; className: string }) {
  return (
    <span
      className={className}
      style={{ backgroundColor: STATUS_META[status].color }}
      aria-hidden
    />
  );
}

/** One show's popup body; a multi-show pin stacks several of these. */
export function ShowPopupBody({ show, status }: LocatedShow) {
  const entryDogLink = useEntryDogLink();
  // MYK9-3179: the price that applies today, the same one the list and the show page print.
  const listedFee = listedEntryFee(show, showEntryWindow(show));
  return (
    <div className="min-w-[200px] space-y-1">
      <p className="font-semibold leading-snug">{show.name}</p>
      <p className="text-xs text-muted-foreground">
        {formatShowDateRange(show.startDate, show.endDate)}
      </p>
      {show.location && <p className="text-xs text-muted-foreground">{show.location}</p>}
      <p className="text-xs">
        <StatusDot status={status} className="mr-1.5 inline-block h-2 w-2 rounded-full" />
        {STATUS_META[status].label}
        {listedFee !== null && listedFee > 0 && <> &middot; entry fee {formatFee(listedFee)}</>}
      </p>
      <Link
        to={entryDogLink(`/shows/${show.id}`)}
        className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
      >
        View show <ArrowRight className="h-3.5 w-3.5" />
      </Link>
    </div>
  );
}

/** Popup for a pin holding several shows: a scrollable list, one body each. */
export function GroupPopupBody({ shows }: { shows: LocatedShow[] }) {
  return (
    <div className="max-h-64 min-w-[220px] space-y-3 overflow-y-auto pr-1">
      {shows.map(item => (
        <div key={item.show.id} className="border-b border-border pb-3 last:border-b-0 last:pb-0">
          <ShowPopupBody {...item} />
        </div>
      ))}
    </div>
  );
}
