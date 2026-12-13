import React from 'react';
import { useSearchParams } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { ClubShow } from './types';
import type { ClubShowsStatus } from './useClubShows';
import { UpcomingShowsTab } from './UpcomingShowsTab';
import { PastShowsTab } from './PastShowsTab';
import { ClubShowsUnsettled } from './ClubShowsUnsettled';

interface ClubShowsPanelProps {
  upcomingShows: ClubShow[];
  pastShows: ClubShow[];
  status: ClubShowsStatus;
  onRetry: () => void;
  onViewShowDetails: (showId: string) => void;
  onRegisterForShow: (showId: string) => void;
  /** Omitted when the viewer cannot create shows for this club (MYK9-890). */
  onAddShow?: (() => void) | undefined;
}

const SEGMENT =
  'inline-flex min-h-11 items-center px-3.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring';

/**
 * The Shows tab (MYK9-3003): Upcoming and Past share one tab, with their counts in the toggle.
 * Add show is the one filled button. A club that never had a show has no toggle, only the one
 * invitation to create the first.
 */
export const ClubShowsPanel: React.FC<ClubShowsPanelProps> = ({
  upcomingShows,
  pastShows,
  status,
  onRetry,
  onViewShowDetails,
  onRegisterForShow,
  onAddShow,
}) => {
  // The list lives in the URL (`?list=past`) so Back from a show returns to the same list. An old
  // `?tab=past` link also reads as Past; choosing a list clears it.
  const [searchParams, setSearchParams] = useSearchParams();
  const view: 'upcoming' | 'past' =
    searchParams.get('list') === 'past' || searchParams.get('tab') === 'past' ? 'past' : 'upcoming';
  const setView = (next: 'upcoming' | 'past') =>
    setSearchParams(
      prev => {
        const params = new URLSearchParams(prev);
        if (params.get('tab') === 'past') params.delete('tab');
        if (next === 'past') params.set('list', 'past');
        else params.delete('list');
        return params;
      },
      { replace: true }
    );

  if (status !== 'ready') {
    return <ClubShowsUnsettled status={status} onRetry={onRetry} />;
  }

  const hasShows = upcomingShows.length + pastShows.length > 0;
  if (!hasShows) {
    return (
      <UpcomingShowsTab
        shows={[]}
        {...tabHandlers(onViewShowDetails, onRegisterForShow, onAddShow)}
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div
          role="group"
          aria-label="Show list"
          className="inline-flex overflow-hidden rounded-lg border border-border bg-card"
        >
          {(
            [
              ['upcoming', 'Upcoming', upcomingShows.length],
              ['past', 'Past', pastShows.length],
            ] as const
          ).map(([id, label, count]) => (
            <button
              key={id}
              type="button"
              aria-current={view === id ? 'true' : undefined}
              onClick={() => setView(id)}
              className={cn(
                SEGMENT,
                view === id
                  ? 'bg-muted text-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {label} ({count})
            </button>
          ))}
        </div>
        {onAddShow && (
          <Button type="button" onClick={onAddShow} className="ml-auto h-11 gap-2">
            <Plus className="h-4 w-4" />
            Add show
          </Button>
        )}
      </div>
      {view === 'upcoming' ? (
        <UpcomingShowsTab
          shows={upcomingShows}
          hasPastShows={pastShows.length > 0}
          {...tabHandlers(onViewShowDetails, onRegisterForShow, undefined)}
        />
      ) : (
        <PastShowsTab shows={pastShows} onViewShowDetails={onViewShowDetails} />
      )}
    </div>
  );
};

function tabHandlers(
  onViewShowDetails: (id: string) => void,
  onRegisterForShow: (id: string) => void,
  onAddShow: (() => void) | undefined
) {
  return { onViewShowDetails, onRegisterForShow, onAddShow };
}
