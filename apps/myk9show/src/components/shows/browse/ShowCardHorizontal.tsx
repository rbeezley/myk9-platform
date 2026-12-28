import React from 'react';
import { Link } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { Checkbox } from '@/components/ui/checkbox';
import { ChevronRight, MapPin } from 'lucide-react';
import { formatFee } from '@/utils/format';
import { useEntryDogLink } from '@/features/registration/entryDogContext';
import { DateCircle } from '@/components/shows/DateCircle';
import { PracticeShowBadge } from '@/components/shows/PracticeShow';
import { EntryStatusBadge } from '@/components/shows/EntryStatusBadge';
import { StatusBadge } from '@/components/status';
import { getEntryStatus } from '@/utils/entryStatusUtils';
import { getTypeBadge } from '@/utils/browseShowsUtils';
import { getShowCardStatus } from '@/utils/showCardUtils';
import { formatShowDateRange } from '@/lib/format/dates';
import { formatMiles } from '@/features/location/distance';
import type { Show } from '@/types/show-types';
import { showEntryWindow } from '@/features/_shared/landing/entryWindowContext';
import { listedEntryFee } from '@/components/shows/overview/quickInfoLabels';

export interface ShowCardHorizontalProps {
  show: Show;
  userHasEntries?: boolean;
  isSelected?: boolean;
  onToggleSelect?: () => void;
  /** Miles from the visitor's chosen location; omitted when unknown. */
  distanceMiles?: number | null;
  /** Name a draft show, for the manager's own list. */
  markDraft?: boolean;
}

/** "Tulsa, OK" from the show's own city and state; the full location text when either is missing. */
export function showPlace(show: Pick<Show, 'city' | 'state' | 'location'>): string | undefined {
  const city = show.city?.trim();
  const state = show.state?.trim();
  if (city && state) return `${city}, ${state}`;
  return show.location || undefined;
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
  markDraft = false,
}) => {
  const entryDogLink = useEntryDogLink();
  const entryStatus = getEntryStatus(show, userHasEntries);
  const showCardStatus = getShowCardStatus(show, entryStatus.status);
  // MYK9-3179: the price that applies today, the same one the show page and the wizard print.
  const listedFee = listedEntryFee(show, showEntryWindow(show));
  const place = showPlace(show);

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
      <div className="flex flex-row items-start gap-3 p-4">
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
          <DateCircle
            startDate={show.startDate}
            endDate={show.endDate}
            status={showCardStatus}
            showOtherYear
          />
        </div>

        {/* Center: club, name, place, then registry, fee and entry status */}
        <div className="flex-1 min-w-0 space-y-1">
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

          <h3 className="text-lg font-semibold leading-tight group-hover:text-primary transition-colors break-words min-w-0">
            {show.name}
          </h3>

          {/* City and state from the show's own fields; the full address lives on the detail page. */}
          {place && (
            <p className="text-sm text-foreground/80 break-words">
              <MapPin className="mr-1.5 -mt-0.5 inline h-3.5 w-3.5" aria-hidden="true" />
              <span data-testid="show-place">{place}</span>
              {distanceMiles !== null && (
                <span className="font-medium text-foreground" data-testid="show-distance">
                  {' '}
                  · {formatMiles(distanceMiles)}
                </span>
              )}
            </p>
          )}

          {/* Registry, fee and entry status share the last row. */}
          <div className="flex items-center gap-x-2 gap-y-1 flex-wrap pt-0.5">
            {markDraft && show.status === 'draft' && (
              <StatusBadge family="show" status="draft" className="text-xs" />
            )}
            <PracticeShowBadge show={show} />
            {getTypeBadge(show.organization)}
            {show.events
              .filter(e => e !== show.organization)
              .map(event => (
                <React.Fragment key={event}>{getTypeBadge(event)}</React.Fragment>
              ))}
            {show.preEntryFee && listedFee !== null && (
              <span className="text-sm text-muted-foreground">{formatFee(listedFee)}</span>
            )}
            <EntryStatusBadge show={show} userHasEntries={userHasEntries} size="sm" />
          </div>
        </div>

        {/* Trailing arrow — terracotta for actionable shows, muted for closed */}
        <ChevronRight
          className={cn(
            'mt-1 h-5 w-5 flex-shrink-0 transition-colors opacity-50 group-hover:opacity-100',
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
