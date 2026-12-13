import React from 'react';
import { Calendar, MapPin, Eye, ExternalLink, Plus, MoreVertical } from 'lucide-react';
import { accentBorderStyle } from '@/lib/branding';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { ClubShow } from './types';
import { getShowStatus } from './utils';
import { ShowCardTitleRow } from './ShowCardTitleRow';
import { formatShortCalendarDate } from '@/lib/format/dates';

interface UpcomingShowsTabProps {
  shows: ClubShow[];
  onViewShowDetails: (showId: string) => void;
  onRegisterForShow: (showId: string) => void;
  /** Omitted when the viewer cannot create shows for this club (MYK9-890). */
  onAddShow?: (() => void) | undefined;
  /** Past shows exist, so an empty list means no upcoming dates, not no shows ever. */
  hasPastShows?: boolean;
}

export const UpcomingShowsTab: React.FC<UpcomingShowsTabProps> = ({
  shows,
  onViewShowDetails,
  onRegisterForShow,
  onAddShow,
  hasPastShows = false,
}) => {
  if (shows.length === 0) {
    return (
      <div className="text-center py-16 px-8 bg-muted/50 rounded-2xl border border-dashed border-border">
        <Calendar className="w-16 h-16 mx-auto mb-4 text-muted-foreground opacity-60" />
        <div className="text-lg font-medium mb-2 text-foreground">No Upcoming Shows</div>
        <div className="text-sm text-muted-foreground leading-relaxed mb-5">
          {hasPastShows
            ? onAddShow
              ? 'Nothing is scheduled ahead. Past shows are under Past Shows.'
              : "Nothing is scheduled ahead. Past shows are under Past Shows. Shows are added by the club's admins and appointed secretaries."
            : onAddShow
              ? "This club doesn't have any shows scheduled yet. Add your first show to get started organizing events."
              : "This club doesn't have any shows scheduled yet. Shows are added by the club's admins and appointed secretaries."}
        </div>
        {onAddShow && (
          <Button onClick={onAddShow} className="inline-flex items-center gap-2">
            <Plus className="w-4 h-4" />
            {hasPastShows ? 'Add a Show' : 'Add First Show'}
          </Button>
        )}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      {shows.map(show => {
        const showStatus = getShowStatus(show.date, true);

        return (
          <div
            key={show.id}
            className="relative bg-card border border-border rounded-2xl p-5 hover:shadow-lg transition-all duration-300 hover:-translate-y-1 hover:border-primary/30 cursor-pointer"
            style={accentBorderStyle(show.accentColor)}
          >
            <button
              type="button"
              aria-label={`View ${show.name}`}
              className="absolute inset-0 z-0 rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              onClick={() => onViewShowDetails(show.id)}
            />
            <div className="pointer-events-none relative z-[1]">
              <ShowCardTitleRow
                name={show.name}
                statusLabel={showStatus.label}
                statusClassName={
                  showStatus.status === 'upcoming'
                    ? 'bg-green-500/10 text-green-500 border border-green-500/20'
                    : showStatus.status === 'registration'
                      ? 'bg-blue-500/10 text-blue-500 border border-blue-500/20'
                      : 'bg-purple-500/10 text-purple-500 border border-purple-500/20'
                }
              >
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-11 w-11 p-0"
                      aria-label={`Actions for ${show.name}`}
                    >
                      <MoreVertical className="h-4 w-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => onViewShowDetails(String(show.id))}>
                      <Eye className="mr-2 h-4 w-4" />
                      View Details
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => onRegisterForShow(show.id)}>
                      <ExternalLink className="mr-2 h-4 w-4" />
                      Enter
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </ShowCardTitleRow>
              <div className="flex items-center gap-3 text-sm text-muted-foreground mb-3">
                <div className="flex items-center gap-1">
                  <Calendar className="w-3 h-3" />
                  {formatShortCalendarDate(show.date)}
                </div>
                <div className="flex items-center gap-1">
                  <MapPin className="w-3 h-3" />
                  {show.location}
                </div>
              </div>
              {show.description && (
                <div className="text-sm text-foreground leading-relaxed">{show.description}</div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
};
