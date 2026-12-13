import React from 'react';
import { Link } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { Checkbox } from '@/components/ui/checkbox';
import { ChevronRight, MapPin } from 'lucide-react';
import { formatFee } from '@/utils/format';
import { useEntryDogLink } from '@/features/registration/entryDogContext';
import { DateCircle } from '@/components/shows/DateCircle';
import { EntryStatusBadge } from '@/components/shows/EntryStatusBadge';
import { getEntryStatus } from '@/utils/entryStatusUtils';
import { getTypeBadge } from '@/utils/browseShowsUtils';
import { getShowCardStatus } from '@/utils/showCardUtils';
import { formatShowDateRange } from '@/lib/format/dates';
import { formatMiles } from '@/features/location/distance';
import type { Show } from '@/types/show-types';

export interface ShowCardHorizontalProps {
  show: Show;
  userHasEntries?: boolean;
  isSelected?: boolean;
  onToggleSelect?: () => void;
  /** Miles from the visitor's chosen location; omitted when unknown. */
  distanceMiles?: number | null;
}

/**
 * Horizontal show card for BrowseShowsPage.
 * Clickable — navigates to show details.
 */
export const ShowCardHorizontal: React.FC<ShowCardHorizontalProps> = ({
  show,
  userHasEntries = false,
  isSelected = false,
  onToggleSelect,
  distanceMiles = null,
}) => {
  const entryDogLink = useEntryDogLink();
  const entryStatus = getEntryStatus(show, userHasEntries);
  const showCardStatus = getShowCardStatus(show, entryStatus.status);

  return (
    <div
      data-testid="show-card"
      className={cn(
        'group relative overflow-hidden rounded-xl bg-card shadow-card cursor-pointer',
        'transition-all duration-200 ease-out',
        'hover:shadow-card-hover',
        entryStatus.status === 'closing_soon' && 'ring-2 ring-warning',
        isSelected && 'ring-2 ring-ring'
      )}
    >
      <Link
        to={entryDogLink(`/shows/${show.id}`)}
        className="absolute inset-0 z-10 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        aria-label={`View ${show.name}`}
      />
      <div className="flex flex-row items-center gap-3 p-4">
        {/* Left: checkbox + DateCircle */}
        <div className="flex items-center gap-3 flex-shrink-0">
          {onToggleSelect && (
            <div
              onClick={e => e.stopPropagation()}
              onKeyDown={e => e.stopPropagation()}
              className="relative z-20"
              role="presentation"
            >
              <Checkbox
                checked={isSelected}
                onCheckedChange={() => onToggleSelect()}
                aria-label={`Select ${show.name}`}
              />
            </div>
          )}
          <DateCircle startDate={show.startDate} endDate={show.endDate} status={showCardStatus} />
        </div>

        {/* Center: title + meta + tags */}
        <div className="flex-1 min-w-0 space-y-1.5">
          <div className="flex items-start gap-2 flex-wrap">
            <h3 className="text-base font-semibold leading-tight group-hover:text-primary transition-colors break-words min-w-0">
              {show.name}
            </h3>
            <EntryStatusBadge show={show} userHasEntries={userHasEntries} size="sm" />
          </div>

          {/* Club and dates flow as one line of text so a wrap never strands the separator. */}
          {(show.clubName || show.startDate) && (
            <p className="text-sm text-muted-foreground break-words" data-testid="show-club-date">
              {show.clubName && <span>{show.clubName}</span>}
              {show.clubName && show.startDate && (
                <span className="mx-2 text-muted-foreground/30">|</span>
              )}
              {show.startDate && <span>{formatShowDateRange(show.startDate, show.endDate)}</span>}
            </p>
          )}

          {/* Location, distance and fee also flow inline, so nothing is squeezed into a column. */}
          {(show.location || show.preEntryFee) && (
            <p className="text-sm text-muted-foreground break-words">
              {show.location && (
                <>
                  <MapPin className="mr-1.5 -mt-0.5 inline h-3.5 w-3.5" />
                  <span data-testid="show-place">{show.location}</span>
                  {distanceMiles !== null && (
                    <span className="font-medium text-foreground" data-testid="show-distance">
                      {' '}
                      · {formatMiles(distanceMiles)}
                    </span>
                  )}
                </>
              )}
              {show.location && show.preEntryFee && <span className="mx-2">&middot;</span>}
              {show.preEntryFee && formatFee(show.preEntryFee)}
            </p>
          )}

          {/* Tags: org badge + trial type badges */}
          <div className="flex items-center gap-1.5 flex-wrap">
            {getTypeBadge(show.organization)}
            {show.events
              .filter(e => e !== show.organization)
              .map(event => (
                <React.Fragment key={event}>{getTypeBadge(event)}</React.Fragment>
              ))}
          </div>
        </div>

        {/* Trailing arrow — terracotta for actionable shows, muted for closed */}
        <ChevronRight
          className={cn(
            'h-5 w-5 flex-shrink-0 transition-colors opacity-50 group-hover:opacity-100',
            entryStatus.canEnter ? 'text-primary' : 'text-muted-foreground'
          )}
          aria-hidden="true"
        />
      </div>
    </div>
  );
};

/**
 * Skeleton placeholder for loading states.
 */
export const ShowCardHorizontalSkeleton: React.FC = () => (
  <div className="rounded-xl bg-card shadow-card p-4">
    <div className="flex flex-row items-center gap-3">
      <div className="flex-shrink-0">
        <div className="w-14 h-14 rounded-xl bg-muted animate-pulse" />
      </div>
      <div className="flex-1 space-y-2">
        <div className="h-5 w-48 bg-muted rounded animate-pulse" />
        <div className="h-4 w-32 bg-muted rounded animate-pulse" />
        <div className="flex gap-2">
          <div className="h-5 w-16 bg-muted rounded-full animate-pulse" />
          <div className="h-5 w-16 bg-muted rounded-full animate-pulse" />
        </div>
      </div>
      <div className="h-5 w-5 bg-muted rounded animate-pulse flex-shrink-0" />
    </div>
  </div>
);

export default ShowCardHorizontal;
