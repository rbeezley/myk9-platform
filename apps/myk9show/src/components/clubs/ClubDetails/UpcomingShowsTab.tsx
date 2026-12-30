import React from 'react';
import { Calendar, MapPin, Eye, ExternalLink, Plus, MoreHorizontal } from 'lucide-react';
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
import { formatShowDateRange } from '@/lib/format/dates';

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
    if (hasPastShows) {
      return (
        <div className="py-10 text-center text-sm text-muted-foreground">
          No upcoming shows. Past shows are under Past.
        </div>
      );
    }
    // A club with no shows at all: the one invitation (MYK9-3005 keeps this the single prompt).
    return (
      <div className="px-4 py-6 text-center">
        <div className="mb-1 text-base font-semibold text-foreground">
          {onAddShow ? 'Create your first show' : 'No shows yet'}
        </div>
        <div className="mx-auto mb-4 max-w-md text-sm leading-relaxed text-muted-foreground">
          {onAddShow
            ? 'Start with a private draft. Publish when your club is approved and you are ready.'
            : "Shows are added by the club's admins and appointed secretaries."}
        </div>
        {onAddShow && (
          <Button onClick={onAddShow} className="inline-flex h-11 items-center gap-2">
            <Plus className="h-4 w-4" />
            Add show
          </Button>
        )}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      {shows.map(show => {
        const showStatus = getShowStatus(show.date, true, show.cancelled);

        return (
          <div
            key={show.id}
            className="relative bg-card border border-border rounded-2xl p-5 hover:shadow-lg transition-all duration-300 hover:-translate-y-1 hover:border-primary/30 cursor-pointer"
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
                  showStatus.status === 'cancelled'
                    ? 'bg-destructive/10 text-destructive border border-destructive/20'
                    : showStatus.status === 'upcoming'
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
                      <MoreHorizontal className="h-4 w-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => onViewShowDetails(String(show.id))}>
                      <Eye className="mr-2 h-4 w-4" />
                      View Details
                    </DropdownMenuItem>
                    {!show.cancelled && (
                      <DropdownMenuItem onClick={() => onRegisterForShow(show.id)}>
                        <ExternalLink className="mr-2 h-4 w-4" />
                        Enter
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              </ShowCardTitleRow>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground mb-3">
                <div className="flex items-center gap-1">
                  <Calendar className="w-3 h-3" />
                  {formatShowDateRange(show.date, show.endDate)}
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
