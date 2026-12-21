/**
 * Shown on My Shows when the exhibitor has no upcoming entries (MYK9-3294 phase 6): says so once,
 * then lists the shows at clubs they follow that are open now or open soon, each linking to its
 * existing show page. Nothing here enters a show; Find a show stays the page's one way to search.
 *
 * @module MyEntriesPage/modules/NoUpcomingEntriesSection
 */

import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { useMyFollowedClubs } from '@/features/club-follows/useClubFollow';
import { useBrowseShowsList } from '@/hooks/useBrowseShowsList';
import { useDirectoryViewer } from '@/hooks/useDirectoryViewer';
import type { MyShowGroup } from './groupEntriesByShow';
import {
  buildFollowedClubShows,
  hasUpcomingShow,
  type FollowedClubShow,
  type FollowedClubShows,
} from './followedClubShows';

interface NoUpcomingEntriesSectionProps {
  /** Every show the exhibitor has entries for, never the filtered list. */
  groups: readonly MyShowGroup[];
  now: Date;
}

function ShowRow({ show }: { show: FollowedClubShow }) {
  return (
    <li
      data-testid="followed-club-show"
      className="flex flex-wrap items-center justify-between gap-3 py-3"
    >
      <div className="min-w-0">
        <h4 className="font-semibold text-foreground">{show.showName}</h4>
        {show.details && <p className="text-sm text-muted-foreground">{show.details}</p>}
        <p className="text-sm text-foreground">{show.window}</p>
      </div>
      <Button asChild variant="outline" className="min-h-[44px] shrink-0">
        <Link to={`/shows/${show.showId}`} aria-label={`View ${show.showName}`}>
          View show
        </Link>
      </Button>
    </li>
  );
}

function ShowList({ shows }: { shows: FollowedClubShow[] }) {
  return (
    <ul className="divide-y divide-border rounded-lg border border-border bg-card px-4">
      {shows.map(show => (
        <ShowRow key={show.showId} show={show} />
      ))}
    </ul>
  );
}

/** The lists alone, so a test can render any state without the data hooks. */
export function FollowedClubShowsView({
  lists,
  followsClubs,
}: {
  lists: FollowedClubShows;
  /** null while the followed clubs are unknown (loading, offline or failed). */
  followsClubs: boolean | null;
}) {
  const { openNow, openingSoon } = lists;
  return (
    <section
      aria-labelledby="no-upcoming-heading"
      data-testid="no-upcoming-entries"
      className="space-y-3"
    >
      <h2 id="no-upcoming-heading" className="text-lg font-semibold text-foreground">
        You have no upcoming entries.
      </h2>
      {openNow.length > 0 && (
        <div className="space-y-2">
          <h3 className="font-semibold text-foreground">Open now at clubs you follow</h3>
          <ShowList shows={openNow} />
        </div>
      )}
      {openingSoon.length > 0 && (
        <div className="space-y-2">
          <h3 className="font-semibold text-foreground">Opening soon at clubs you follow</h3>
          <ShowList shows={openingSoon} />
        </div>
      )}
      {followsClubs === false && (
        <p className="text-sm text-muted-foreground">
          Follow a club from its page to see its new shows here.
        </p>
      )}
      {followsClubs === true && openNow.length === 0 && openingSoon.length === 0 && (
        <p className="text-sm text-muted-foreground">
          None of the clubs you follow has a show taking entries right now.
        </p>
      )}
    </section>
  );
}

function FollowedClubShowsLoader({
  enteredShowIds,
  now,
}: {
  enteredShowIds: ReadonlySet<string>;
  now: Date;
}) {
  const { isSignedIn } = useDirectoryViewer();
  const { data: clubs } = useMyFollowedClubs(isSignedIn);
  const { shows } = useBrowseShowsList();
  const followedClubIds = useMemo(() => new Set((clubs ?? []).map(club => club.clubId)), [clubs]);
  const lists = useMemo(
    () => buildFollowedClubShows(shows, followedClubIds, enteredShowIds, now),
    [shows, followedClubIds, enteredShowIds, now]
  );
  return (
    <FollowedClubShowsView
      lists={lists}
      followsClubs={clubs === undefined ? null : clubs.length > 0}
    />
  );
}

/**
 * Renders nothing while any entered show is still to come; only then does it read the followed
 * clubs, so an exhibitor with upcoming entries costs no extra request.
 */
export function NoUpcomingEntriesSection({ groups, now }: NoUpcomingEntriesSectionProps) {
  const enteredShowIds = useMemo(
    () => new Set(groups.map(group => group.showId).filter(Boolean)),
    [groups]
  );
  if (hasUpcomingShow(groups, now)) return null;
  return <FollowedClubShowsLoader enteredShowIds={enteredShowIds} now={now} />;
}
