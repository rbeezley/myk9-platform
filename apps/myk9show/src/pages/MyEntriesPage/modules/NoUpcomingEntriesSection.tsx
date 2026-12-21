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
import { savedSearchHref, useSavedBrowseSearch } from '@/hooks/useSavedBrowseSearch';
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
  /** Shown under the first-run welcome (no entries at all). */
  firstRun?: boolean;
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
  showsKnown,
  savedSearchLink,
  firstRun = false,
}: {
  lists: FollowedClubShows;
  /** null while the followed clubs are unknown (loading, offline or failed). */
  followsClubs: boolean | null;
  /** The shows list has loaded; until then an empty list proves nothing. */
  showsKnown: boolean;
  /** Find Shows with the exhibitor's saved search applied, or null when none is saved. */
  savedSearchLink: string | null;
  /** Under the first-run welcome, which already says no show is entered: no "no upcoming" line. */
  firstRun?: boolean;
}) {
  const { openNow, openingSoon } = lists;
  const anyShows = openNow.length > 0 || openingSoon.length > 0;
  if (firstRun && !anyShows && !savedSearchLink) return null;
  return (
    <section
      aria-labelledby="no-upcoming-heading"
      data-testid="no-upcoming-entries"
      className="space-y-3"
    >
      <h2 id="no-upcoming-heading" className="text-lg font-semibold text-foreground">
        {firstRun ? 'Find your next show' : 'You have no upcoming entries.'}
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
      {!firstRun && followsClubs === false && (
        <p className="text-sm text-muted-foreground">
          Follow a club from its page to see its new shows here.
        </p>
      )}
      {!firstRun && followsClubs === true && showsKnown && !anyShows && (
        <p className="text-sm text-muted-foreground">
          None of the clubs you follow has a show taking entries right now.
        </p>
      )}
      {savedSearchLink && (
        <Link
          to={savedSearchLink}
          className="inline-flex min-h-[44px] items-center text-sm font-medium text-primary underline-offset-4 hover:underline"
        >
          Use your saved search on Find Shows
        </Link>
      )}
    </section>
  );
}

function FollowedClubShowsLoader({
  enteredShowIds,
  now,
  firstRun,
}: {
  enteredShowIds: ReadonlySet<string>;
  now: Date;
  firstRun: boolean;
}) {
  const { isSignedIn } = useDirectoryViewer();
  const { data: clubs } = useMyFollowedClubs(isSignedIn);
  const { shows, isLoading, showsError, showsOffline } = useBrowseShowsList();
  const { saved } = useSavedBrowseSearch();
  const followedClubIds = useMemo(() => new Set((clubs ?? []).map(club => club.clubId)), [clubs]);
  const lists = useMemo(
    () => buildFollowedClubShows(shows, followedClubIds, enteredShowIds, now),
    [shows, followedClubIds, enteredShowIds, now]
  );
  return (
    <FollowedClubShowsView
      lists={lists}
      followsClubs={clubs === undefined ? null : clubs.length > 0}
      showsKnown={!isLoading && !showsError && !showsOffline}
      savedSearchLink={saved ? savedSearchHref(saved) : null}
      firstRun={firstRun}
    />
  );
}

/**
 * Renders nothing while any entered show is still to come; only then does it read the followed
 * clubs, so an exhibitor with upcoming entries costs no extra request. The caller decides that
 * the entry read is confirmed: an offline or failed read proves nothing about upcoming entries.
 */
export function NoUpcomingEntriesSection({
  groups,
  now,
  firstRun = false,
}: NoUpcomingEntriesSectionProps) {
  const enteredShowIds = useMemo(
    () => new Set(groups.map(group => group.showId).filter(Boolean)),
    [groups]
  );
  if (hasUpcomingShow(groups, now)) return null;
  return <FollowedClubShowsLoader enteredShowIds={enteredShowIds} now={now} firstRun={firstRun} />;
}
