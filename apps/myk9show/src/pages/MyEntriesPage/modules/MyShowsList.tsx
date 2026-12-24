/**
 * The My Shows list: one column at every width. Today's show first, then upcoming shows soonest
 * first as rows that open in place, then "Past shows", collapsed to its count and latest result,
 * opening to past show rows with their results. `?show=` scrolls to that show (`useShowAnchor`).
 *
 * Lives here rather than in `index.tsx` because that file is at the 500-line
 * cap and CI's quality ratchet fails any regression (D10). The page hands this
 * component `filteredEntries` (every entry, or a receipt scope's); the grouping
 * is a render-time view (D2, D3).
 *
 * @module MyEntriesPage/modules/MyShowsList
 */

import React from 'react';
import { useEntryCloseNow } from './useEntryCloseNow';
import { ChevronDown } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { cn } from '@/lib/utils';
import type { ResultCardModel } from '@/features/result-card';
import { useMyPayments } from '@/features/payments/useMyPayments';
import { ALL_PAYMENT_YEARS } from '@/features/payments/paymentYearFilter';
import { useViewerId } from '@/hooks/useViewerId';
import type { UserEntriesSource } from '@/services/database/entries';
import type { ShowMoneyKind } from './showMoneyState';
import { buildShowGroupIndex, groupEntriesByShow } from './groupEntriesByShow';
import type { MyShowClass, MyShowDog, MyShowGroup } from './groupEntriesByShow';
import { MyShowGroupCard } from './MyShowGroup';
import { firstResultsPromptClassId } from './firstResultsPromptClass';
import { useResultsPromptableShowIds } from '@/hooks/queries/useShowSettingsDatabase';
import { usePaperClaims } from '@/features/at-show/usePaperClaims';
import { useMyShowJudges } from './useMyShowJudges';
import type { LeaveClassTarget, MyEntry } from './my-entries-types';
import { SELECTED_SHOW_PARAM, splitShowsIntoSections } from './myShowSections';
import { showSectionId, useShowAnchor } from './useShowAnchor';
import type { WaitListEntry } from '@/types/waitlist-types';
import type { WaitlistActions } from './useWaitlistActions';
import { ShowStandings } from './ShowStandings';
import { latestResultSummary } from './showResults';
import { StandingOnlyShowRow } from './StandingOnlyShowRow';
import {
  groupStandingsByShow,
  showKeyOfPlace,
  standingNotes,
  standingOnlyShows,
  type StandingShow,
} from './standingShows';
import type { DrawRequestsState } from './useDrawRequests';
import { startOfLocalDay } from './myEntriesStats.helpers';

/**
 * Group the filtered orders into the show groups the list renders.
 *
 * Exported beside the component it feeds (design D2) so the memo and its only
 * consumer stay in one place; that costs the fast-refresh rule below, which is
 * a dev-server nicety rather than a correctness constraint.
 */
// eslint-disable-next-line react-refresh/only-export-components
export function useMyShowGroups(filteredEntries: MyEntry[]): MyShowGroup[] {
  return React.useMemo(() => groupEntriesByShow(filteredEntries), [filteredEntries]);
}

export interface MyShowsListProps {
  filteredEntries: MyEntry[];
  /**
   * The viewer manages some show, so a show page may open in its management shell for them: their
   * upcoming rows keep the full cards with their own class tools (MYK9-3433 step 4b).
   */
  viewerManagesShows?: boolean | undefined;
  /**
   * The account's FULL, unscoped order set — used only so the paid
   * confirmation strip can sum a show's paid entries without shifting under a
   * receipt scope (MYK9-804). Defaults to `filteredEntries`.
   */
  allOrders?: MyEntry[] | undefined;
  /**
   * Where the rows came from. Passed straight through to each show group, which
   * hands it to the one money derivation. This list reads it for nothing.
   */
  source: UserEntriesSource;
  selfCheckinByClassId?: Record<string, boolean> | undefined;
  seenResultReleaseKeys: Set<string>;
  /**
   * `showId:dogId` of each dog whose day check-in the Today panel already offers. Those cards
   * leave the day button to the panel, so one dog never shows two (MYK9-3294).
   */
  dayCheckInInPanel?: ReadonlySet<string> | undefined;
  onCheckInDay: (dog: MyShowDog, classes: MyShowClass[]) => void;
  onOpenCheckIn: (order: MyEntry, cls: MyShowClass) => void;
  onOpenEdit: (orders: MyEntry[]) => void;
  onOpenReceipts: (group: MyShowGroup, moneyKind: ShowMoneyKind) => void;
  /** MYK9-631 AC3: leaving one class, threaded to the class row that owns it. */
  onLeaveClass: (target: LeaveClassTarget) => void;
  /** Re-read the entries after a class change request is sent or taken back. */
  onClassChanged?: (() => void | Promise<void>) | undefined;
  onResultRevealClick?: ((model: ResultCardModel) => void) | undefined;
  /**
   * The instant the whole list reckons against. Injectable so tests can place
   * themselves on a trial day without faking the global clock; the page never
   * passes it.
   */
  now?: Date | undefined;
  /** Shown in place of the list when there are no shows (the page's empty-state card). */
  emptyState?: React.ReactNode;
  /**
   * The wait-list places to list, each in its show's row (MYK9-3433 step 5); a show with places
   * and no entries gets a row of its own. Empty while a receipt scope narrows the list.
   */
  waitlistPlaces?: readonly WaitListEntry[] | undefined;
  waitlistActions?: WaitlistActions | undefined;
  /** The places are still being read: say so, so a list without them is not mistaken for final. */
  waitlistLoading?: boolean | undefined;
  /** The draw entries, each listed in its show's row like a wait-list place. */
  drawRequests?: DrawRequestsState | undefined;
}

const NO_PLACES: readonly WaitListEntry[] = [];

export const MyShowsList: React.FC<MyShowsListProps> = ({
  filteredEntries,
  viewerManagesShows = false,
  allOrders: allOrdersProp,
  source,
  selfCheckinByClassId,
  seenResultReleaseKeys,
  dayCheckInInPanel,
  onCheckInDay,
  onOpenCheckIn,
  onOpenEdit,
  onOpenReceipts,
  onLeaveClass,
  onClassChanged,
  onResultRevealClick,
  now: nowProp,
  emptyState,
  waitlistPlaces = NO_PLACES,
  waitlistActions,
  waitlistLoading = false,
  drawRequests,
}) => {
  const groups = useMyShowGroups(filteredEntries);
  const drawLines = drawRequests?.lines;
  const standingShows = React.useMemo(
    () => groupStandingsByShow(waitlistActions ? waitlistPlaces : [], drawLines ?? []),
    [waitlistPlaces, waitlistActions, drawLines]
  );
  const allOrders = allOrdersProp ?? filteredEntries;
  // Indexed once per unfiltered-set change, not per show group, so a page
  // with many shows still builds it a single time per render pass.
  const fullShowIndex = React.useMemo(() => buildShowGroupIndex(allOrders), [allOrders]);
  // One instant for the whole render pass, so the day gate, the money state
  // and the paid-strip window cannot disagree mid-list. Captured in state
  // rather than a `useMemo` — a `new Date()` inside a memo is a dependency
  // that never settles.
  // It refreshes at the next entry-closing instant, so a page left open across a close re-reads
  // every gate (useEntryCloseNow).
  const capturedNow = useEntryCloseNow(allOrders, nowProp === undefined);
  const now = nowProp ?? capturedNow;
  // Shows that hold only places or draw entries: upcoming rows, or rows under Past shows.
  const standingOnly = React.useMemo(
    () =>
      standingOnlyShows(
        standingShows,
        new Set(groups.map(group => group.showId)),
        startOfLocalDay(now).getTime()
      ),
    [standingShows, groups, now]
  );
  const waitOnlyShows = standingOnly.upcoming;
  // The same all-time ledger, under the same cache key, that My Payments lists:
  // the paid strip may only confirm a payment that page shows (MYK9-1275).
  const { data: onlinePayments } = useMyPayments(ALL_PAYMENT_YEARS, useViewerId());

  const judgeTargets = React.useMemo(
    () =>
      groups
        .filter(group => group.showId && !group.isShowUnreadable)
        .map(group => ({
          showId: group.showId,
          classIds: group.dogs.flatMap(dog =>
            dog.classes.map(cls => cls.classId).filter((id): id is string => Boolean(id))
          ),
        })),
    [groups]
  );
  const judgeByClassId = useMyShowJudges(judgeTargets);
  // MYK9-1970: the one paper reader (shows and classes only); no note until the rows load.
  const { paperClassIds } = usePaperClaims(judgeTargets.map(target => target.showId));

  const sections = React.useMemo(() => splitShowsIntoSections(groups, now), [groups, now]);
  // MYK9-1944: one results-public prompt for the whole list, on the first eligible row.
  const promptableShowIds = useResultsPromptableShowIds(
    React.useMemo(() => [...new Set(groups.map(group => group.showId).filter(Boolean))], [groups])
  );
  const resultsPromptClassId = React.useMemo(
    () =>
      firstResultsPromptClassId(
        [...sections.today, ...sections.upcoming, ...sections.past],
        seenResultReleaseKeys,
        onResultRevealClick != null,
        promptableShowIds
      ),
    [sections, seenResultReleaseKeys, onResultRevealClick, promptableShowIds]
  );
  const [searchParams] = useSearchParams();
  const requested = searchParams.get(SELECTED_SHOW_PARAM);
  // A `?waitlistOffer=` link opens the row (or Past shows) holding that place, so it can land there.
  const linkedPlaceShow = showKeyOfPlace(standingShows, searchParams.get('waitlistOffer'));
  // Past shows stay folded away unless the exhibitor is being sent to one (`?show=`, or a receipt
  // scope from My Payments) or has nothing else to look at.
  const wantsPast =
    sections.past.some(
      group =>
        group.key === requested || (linkedPlaceShow !== null && group.showId === linkedPlaceShow)
    ) ||
    standingOnly.past.some(show => show.key === linkedPlaceShow) ||
    searchParams.has('entryIds') ||
    searchParams.has('showId') ||
    (sections.today.length === 0 && sections.upcoming.length === 0 && waitOnlyShows.length === 0);
  const [pastOpen, setPastOpen] = React.useState(wantsPast);
  const latestResult = React.useMemo(
    () => latestResultSummary(sections.past, seenResultReleaseKeys, onResultRevealClick != null),
    [sections, seenResultReleaseKeys, onResultRevealClick]
  );
  React.useEffect(() => {
    if (wantsPast) setPastOpen(true);
  }, [wantsPast]);
  // Upcoming shows are rows that open in place (MYK9-3433 Version D). A row opens by itself when it
  // is the only upcoming show, when a link names it (`?show=`), or when a receipt scope is
  // narrowing the list; a tap then decides, and the choice holds for the visit.
  const [rowToggles, setRowToggles] = React.useState<ReadonlyMap<string, boolean>>(() => new Map());
  const openAllUpcoming =
    sections.upcoming.length + waitOnlyShows.length === 1 ||
    searchParams.has('entryIds') ||
    searchParams.has('showId');
  // A past row opens by itself for a receipt scope, or when it is the only past show.
  const openAllPast =
    sections.past.length + standingOnly.past.length === 1 ||
    searchParams.has('entryIds') ||
    searchParams.has('showId');
  const isRowOpen = (key: string, showKey?: string, past = false) =>
    rowToggles.get(key) ??
    ((past ? openAllPast : openAllUpcoming) ||
      key === requested ||
      (showKey !== undefined && showKey === linkedPlaceShow));
  const setRowOpen = (key: string, open: boolean) =>
    setRowToggles(prev => new Map(prev).set(key, open));
  const highlightedKey = useShowAnchor(
    groups.map(group => group.key),
    pastOpen
  );

  const loadingPlaces = waitlistLoading ? (
    <p role="status" className="text-sm text-muted-foreground">
      Checking your waitlist places.
    </p>
  ) : null;
  if (groups.length === 0 && standingShows.size === 0) return loadingPlaces ?? <>{emptyState}</>;

  const exhibitorId = drawRequests?.exhibitorId;
  const standingFor = (group: MyShowGroup) => {
    const show = group.showId ? standingShows.get(group.showId) : undefined;
    return show
      ? {
          node: (
            <ShowStandings
              show={show}
              waitlistActions={waitlistActions}
              exhibitorId={exhibitorId}
            />
          ),
          notes: standingNotes(show, waitlistActions?.now ?? now),
        }
      : undefined;
  };
  const renderStandingOnly = (show: StandingShow, past = false) => (
    <li key={`standing:${show.key}`}>
      <StandingOnlyShowRow
        show={show}
        waitlistActions={waitlistActions}
        exhibitorId={exhibitorId}
        open={isRowOpen(`standing:${show.key}`, show.key, past)}
        onOpenChange={open => setRowOpen(`standing:${show.key}`, open)}
      />
    </li>
  );

  const renderGroup = (group: MyShowGroup, asRow = false, past = false) => (
    <li
      key={group.key}
      id={showSectionId(group.key)}
      data-highlighted={highlightedKey === group.key ? 'true' : undefined}
      className={cn(
        'scroll-mt-24 rounded-xl motion-safe:transition-shadow',
        highlightedKey === group.key && 'ring-2 ring-primary ring-offset-8 ring-offset-background'
      )}
    >
      <MyShowGroupCard
        group={group}
        allOrders={fullShowIndex.get(group.key)?.orders ?? group.orders}
        onlinePayments={onlinePayments}
        source={source}
        now={now}
        selfCheckinByClassId={selfCheckinByClassId}
        judgeByClassId={judgeByClassId}
        paperClassIds={paperClassIds}
        seenResultReleaseKeys={seenResultReleaseKeys}
        resultsPromptClassId={resultsPromptClassId}
        dayCheckInInPanel={dayCheckInInPanel}
        onCheckInDay={onCheckInDay}
        onOpenCheckIn={onOpenCheckIn}
        onOpenEdit={onOpenEdit}
        onOpenReceipts={onOpenReceipts}
        onLeaveClass={onLeaveClass}
        onClassChanged={onClassChanged}
        onResultRevealClick={onResultRevealClick}
        standing={standingFor(group)}
        disclosure={
          asRow
            ? {
                open: isRowOpen(group.key, group.showId, past),
                onOpenChange: open => setRowOpen(group.key, open),
                compact: !viewerManagesShows,
              }
            : undefined
        }
      />
    </li>
  );

  // A show the dogs only wait or draw for takes its place among the upcoming rows by its first day.
  const upcomingRows = [
    ...sections.upcoming.map(group => ({
      at: group.showDate?.getTime(),
      node: renderGroup(group, true),
    })),
    ...waitOnlyShows.map(show => ({
      at: show.showDate?.getTime(),
      node: renderStandingOnly(show),
    })),
  ].sort((a, b) => (a.at ?? Number.MAX_SAFE_INTEGER) - (b.at ?? Number.MAX_SAFE_INTEGER));

  // Past shows, most recent first, whether entered or only waited or drawn for.
  const pastRows = [
    ...sections.past.map(group => ({
      at: group.showDate?.getTime(),
      node: renderGroup(group, true, true),
    })),
    ...standingOnly.past.map(show => ({
      at: show.showDate?.getTime(),
      node: renderStandingOnly(show, true),
    })),
  ].sort((a, b) => (b.at ?? Number.MIN_SAFE_INTEGER) - (a.at ?? Number.MIN_SAFE_INTEGER));
  const pastCount = pastRows.length;
  const labelled = [
    { id: 'today', label: 'Today', count: sections.today.length },
    { id: 'upcoming', label: 'Upcoming shows', count: upcomingRows.length },
  ].filter(section => section.count > 0);

  return (
    <div className="space-y-8">
      {loadingPlaces}
      {labelled.map(section => (
        <section key={section.id} aria-labelledby={`my-shows-${section.id}`} className="space-y-4">
          <h3
            id={`my-shows-${section.id}`}
            className="text-sm font-semibold uppercase tracking-wide text-muted-foreground"
          >
            {section.label}
          </h3>
          {section.id === 'upcoming' ? (
            <ul className="divide-y divide-border border-y border-border">
              {upcomingRows.map(row => row.node)}
            </ul>
          ) : (
            <ul className="space-y-8">{sections.today.map(group => renderGroup(group))}</ul>
          )}
        </section>
      ))}
      {pastCount > 0 && (
        <section aria-labelledby="my-shows-past" className="space-y-2">
          <h3
            id="my-shows-past"
            className="text-sm font-semibold uppercase tracking-wide text-muted-foreground"
          >
            Past shows
          </h3>
          <Collapsible open={pastOpen} onOpenChange={setPastOpen}>
            {/* Collapsed, it still answers "how did we do": the count and the latest result. */}
            <CollapsibleTrigger className="min-h-[44px] gap-3 rounded-lg border border-border px-4 py-2 text-left text-base font-normal text-foreground hover:no-underline">
              <span className="min-w-0 [overflow-wrap:anywhere]">
                <strong>
                  {pastCount} {pastCount === 1 ? 'show' : 'shows'}
                </strong>
                {latestResult && ` · latest: ${latestResult}`}
              </span>
              <ChevronDown className="h-5 w-5 shrink-0" aria-hidden="true" />
            </CollapsibleTrigger>
            <CollapsibleContent>
              <ul className="mt-2 divide-y divide-border border-y border-border">
                {pastRows.map(row => row.node)}
              </ul>
            </CollapsibleContent>
          </Collapsible>
        </section>
      )}
    </div>
  );
};
