/**
 * MyEntriesPage
 * User's show entries management page
 * @module pages/MyEntriesPage
 */

import React, { useCallback, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { BrowseTabs } from '@/components/layout/BrowseTabs';
import { MASTER_DETAIL_QUERY } from '@/components/layout/MasterDetailLayout';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useAuthContext } from '@/hooks/useAuthContext';
import { useEntriesPersonId } from '@/hooks/useEntriesPersonId';
import { deriveMyEntriesDogState } from './modules/myEntriesDogState';
import { useRefreshOnReturn } from '@/hooks/useRefreshOnReturn';
import { useInFlightCount } from '@/hooks/useInFlightCount';
import { useDogsByOwnerQuery } from '@/hooks/queries/useDogsDatabase';
import { useReplicationSync } from '@/hooks/useReplicationSync';
import { DrawRequestsCard } from './modules/DrawRequestsCard';
import { holdsBackUnfilteredEmptyState, useDrawRequests } from './modules/useDrawRequests';
import { ShowTodayCard } from '@/features/show-today/ShowTodayCard';
import { useEntryCloseNow } from './modules/useEntryCloseNow';
import { useTodayClock } from './modules/useTodayClock';
import { groupEntriesByShow } from './modules/groupEntriesByShow';
import { buildShowTodayCardItems } from './modules/myShowsToday';
import { FinishSetupLine } from './modules/FinishSetupLine';
import { FirstRunZeroState } from '@/components/exhibitor/FirstRunZeroState';
import { areReplicationTablesPendingFirstSync } from '@/utils/replicationSyncEmptyState';
import { useCheckInMutation } from '@/hooks/mutations/useCheckInMutation';
import { Calendar as CalendarIcon } from 'lucide-react';
import '@/styles/myk9-show-details.css';
import '@/styles/myk9-my-shows.css';
import { DashboardGreeting } from '@/components/ui/DashboardGreeting';
import { useExhibitorProfile } from '@/hooks/useExhibitorProfile';
import { useMyWaitlistEntries } from '@/hooks/queries/useMyWaitlistEntries';
import { useSelfCheckinMap } from '@/hooks/queries/useSelfCheckinEnabled';
import {
  useMyEntriesData,
  useMyEntriesFilters,
  useMyEntriesDialogs,
  useResultReveal,
  MyShowsList,
  EntriesEmptyState,
  EntriesLoadErrorCard,
  EntriesLoadingSkeleton,
  EntriesIdentityPendingCard,
  UnconfirmedReadNotice,
  UNCONFIRMED_EMPTY_HEADLINE,
  UNCONFIRMED_EMPTY_DETAIL,
  EntryScopeBanner,
  ScopedPaymentSummary,
  MyEntriesDialogGroup,
  WaitListSection,
  EntryFilterStrip,
  MyEntriesOverview,
  type OverviewDog,
  MyShowsListHeading,
} from './modules';
import type { MyEntriesPresentation } from './modules/entriesIdentityState';
import { useMyEntriesPresentation } from './modules/useMyEntriesPresentation';
import { hideOffersShownOnWaitlistCards } from './modules/ownEntryVisibility';
import {
  countDistinctShows,
  useEntryFilterStripVisible,
} from './modules/entryFilterStripVisibility';

const MyEntriesPage: React.FC = () => {
  const { user, firstName } = useAuthContext();
  const checkInMutation = useCheckInMutation({ writer: 'self-checkin-rpc' });
  const { status: syncStatus } = useReplicationSync();
  // MYK9-1531: `isPending` tracks only the newest mutation; count them all.
  const { track: trackCheckIn, inFlight: checkInsInFlight } = useInFlightCount(
    checkInMutation.mutateAsync
  );

  // Data and filters
  const entriesData = useMyEntriesData({
    persistCheckInStatus: trackCheckIn,
  });
  const {
    entries: allEntries,
    balanceSummary,
    source: entriesSource,
    identityState,
    isLoading,
    isError,
    refreshing,
    refreshEntries,
    updateEntryCheckIn,
  } = entriesData;
  // MYK9-1523: coming back to the page re-reads it, held only while a check-in
  // is saving (MYK9-1531: every in-flight check-in, not only the newest).
  // A return during the initial load needs no hold: `loadMyEntries` lets the
  // newer read supersede the older one (`readSeq`).
  useRefreshOnReturn(refreshEntries, true, checkInsInFlight > 0);
  const entriesPresentation: MyEntriesPresentation = useMyEntriesPresentation(entriesData);
  // MYK9-3075: "you haven't entered any shows yet" is false while draw requests exist or are unconfirmed.
  const drawRequests = useDrawRequests();
  const [searchParams, setSearchParams] = useSearchParams();

  // Wait list. Resolved BEFORE the filters below, which need the position count:
  // `waitlist_entries` is a second source of waitlist truth that the `entries`
  // table cannot see, and the Waitlist chip counted only the half it could
  // (MYK9-417). `waitlistSurface` reconciles them.
  const { profile: exhibitorProfile } = useExhibitorProfile();
  const focusedWaitlistOfferId = searchParams.get('waitlistOffer');
  const [focusedOfferHandledId, setFocusedOfferHandledId] = React.useState<string | null>(null);
  const {
    entries: waitlistEntries,
    activePositionCount: activeWaitlistPositionCount,
    isLoading: waitlistLoading,
    withdraw,
    startPayment,
    decline,
    refetchWaitlistOffers,
  } = useMyWaitlistEntries(exhibitorProfile?.id, focusedWaitlistOfferId);
  // MYK9-2811: an offer whose wait-list card is on the page is not listed twice.
  const entries = useMemo(
    () => hideOffersShownOnWaitlistCards(allEntries, waitlistEntries),
    [allEntries, waitlistEntries]
  );

  const {
    filteredEntries,
    filteredResultAnnouncement,
    selectedTab,
    selectedStatus,
    setSelectedStatus,
    statusCounts,
    statusCountsAllWindows,
    setSelectedTab,
    tabCounts,
    scopeMatch,
    clearScope,
    waitlistSurface,
  } = useMyEntriesFilters({
    entries,
    balanceSummary,
    // Active vs displayed: `waitlistEntries` can carry a terminal offer that a
    // `?waitlistOffer=` deep link pulled in to explain. It earns the section,
    // never a place on the chip.
    activeWaitlistPositionCount,
    displayedWaitlistPositionCount: waitlistEntries.length,
    waitlistPositionsLoading: waitlistLoading,
  });

  // Resolve the secretary's self-check-in cascade (class ?? trial ?? show ?? true)
  // for every entered class. The check-in control should reflect whether the
  // secretary has opened self-check-in — not merely whether the entry is unscored.
  const selfCheckinClassIds = useMemo(
    () =>
      Array.from(
        new Set(
          // Only unscored classes render the gated control, so resolving the
          // cascade for scored/past classes would be wasted DB reads (4 per class).
          entries.flatMap(e =>
            e.classes
              .filter(c => !c.isScored)
              .map(c => c.classId)
              .filter((id): id is string => !!id)
          )
        )
      ),
    [entries]
  );
  const selfCheckinByClassId = useSelfCheckinMap(selfCheckinClassIds);
  // MYK9-2988: today's dog, class and time, from the same show groups the list renders.
  const todayNow = useTodayClock();
  // The list keeps its precise entry-close wakes (useEntryCloseNow) and also follows the
  // rollover clock, so the card and the list's check-in rows never disagree about today.
  const closeNow = useEntryCloseNow(entries, true);
  const listNow = closeNow.getTime() > todayNow.getTime() ? closeNow : todayNow;
  const todayCardItems = useMemo(
    () => buildShowTodayCardItems(groupEntriesByShow(entries), todayNow),
    [entries, todayNow]
  );
  const showDayActive = todayCardItems.length > 0;

  const navigate = useNavigate();

  // From lg the dog strip is the My Dogs tab's job.
  const isWide = useMediaQuery(MASTER_DETAIL_QUERY);
  const showFilterStrip = useEntryFilterStripVisible({
    distinctShowCount: countDistinctShows(entries),
    selectedTab,
    selectedStatus,
  });
  const filterStrip = (
    <EntryFilterStrip
      selectedTab={selectedTab}
      onSelectTab={setSelectedTab}
      tabCounts={tabCounts}
      selectedStatus={selectedStatus}
      onSelectStatus={setSelectedStatus}
      statusCounts={statusCounts}
      statusCountsAllWindows={statusCountsAllWindows}
    />
  );

  const ownerId = useEntriesPersonId() ?? '';

  const {
    data: dogs = [],
    isLoading: dogsLoading,
    isPlaceholderData: dogsIsPlaceholder,
  } = useDogsByOwnerQuery(ownerId, !!ownerId);

  const {
    dogs: visibleDogs,
    hasDogs,
    currentUserPersonId,
  } = deriveMyEntriesDogState({
    ownerId,
    dogs,
    isLoading: dogsLoading,
    isPlaceholderData: dogsIsPlaceholder,
  });

  // Tri-state dog ownership for the first-run zero-state. Resolving it eagerly
  // off `dogs.length` flashes "Add Your First Dog" at an exhibitor who *does*
  // own dogs while the query is still in flight. So:
  //   - no ownerId  → the query is disabled and there can be no dogs on file → false
  //   - still loading → ownership unknown → undefined (the CTA stays dog-neutral)
  //   - settled     → the real answer
  // `undefined` is deliberately distinct from `false` so FirstRunZeroState never
  // commits to the no-dogs branch before ownership is known.

  const isInitialEntriesSyncing =
    entries.length === 0 &&
    areReplicationTablesPendingFirstSync(syncStatus, ['entries', 'dogs', 'classes', 'shows']);

  // Dialog state and the result-reveal cluster live in modules/ (MYK9-217).
  // `useResultReveal` also owns the `?resultEntryId=` deep link.
  const dialogs = useMyEntriesDialogs({ updateEntryCheckIn, refreshEntries });
  const reveal = useResultReveal(entries);

  const handleWaitlistOfferDeadlineElapsed = useCallback(() => {
    void refetchWaitlistOffers();
  }, [refetchWaitlistOffers]);
  // Reuse the position card in both filter placements; do not invent an entry card.
  const waitlistSection = waitlistSurface.showPositions ? (
    <div
      onFocusCapture={event => {
        if (event.target.id === `waitlist-offer-${focusedWaitlistOfferId}`)
          setFocusedOfferHandledId(focusedWaitlistOfferId);
      }}
    >
      <WaitListSection
        entries={waitlistEntries}
        isLoading={waitlistLoading}
        onWithdraw={id => withdraw.mutate(id)}
        isWithdrawing={withdraw.isPending}
        onStartPayment={(entryId, waitlistEntryId) => {
          const next = new URLSearchParams(searchParams);
          next.set('waitlistOffer', waitlistEntryId);
          setSearchParams(next, { replace: true });
          startPayment.mutate({ entryId, waitlistEntryId });
        }}
        onDecline={id => {
          const next = new URLSearchParams(searchParams);
          next.set('waitlistOffer', id);
          setSearchParams(next, { replace: true });
          decline.mutate(id);
        }}
        payingEntryId={startPayment.isPending ? (startPayment.variables?.entryId ?? null) : null}
        decliningOfferId={decline.isPending ? (decline.variables ?? null) : null}
        paymentError={startPayment.error?.message ?? null}
        paymentErrorOfferId={
          startPayment.isError ? (startPayment.variables?.waitlistEntryId ?? null) : null
        }
        declineError={decline.error?.message ?? null}
        declineErrorOfferId={decline.isError ? (decline.variables ?? null) : null}
        focusedOfferId={focusedWaitlistOfferId}
        autoFocusHandled={focusedOfferHandledId === focusedWaitlistOfferId}
        onOfferDeadlineElapsed={handleWaitlistOfferDeadlineElapsed}
      />
    </div>
  ) : null;

  // INTENT: the dialogs below are siblings of the page body, never children of
  // it. `isInitialEntriesSyncing` flips on replication sync ticks the exhibitor
  // never triggered, and an early `return` above the dialogs would unmount an
  // Add Dog wizard they are halfway through — silently resetting it to the
  // first tab with an empty form. The body swaps at child 0 of a stable
  // fragment; the dialogs never move from child 1. Do not reintroduce an early
  // `return` here, and do not merely duplicate the dialogs into each branch —
  // differently shaped top-level trees remount them just the same.
  const renderBody = () => {
    // Error state — only takes over the page when there is genuinely nothing to
    // show. With entries already loaded, a failed reload keeps the list on
    // screen and the same card renders inline above it (see the `inline`
    // variant); replacing a readable list with an error is the opposite of
    // "offline is normal, not broken".
    if (isError && !isLoading && entries.length === 0) {
      return <EntriesLoadErrorCard refreshing={refreshing} onRetry={refreshEntries} />;
    }

    // Loading state
    if (isLoading || isInitialEntriesSyncing) {
      return <EntriesLoadingSkeleton />;
    }

    return (
      <div className="min-h-screen bg-background">
        <div>
          {/* Flex stack (not space-y) so the dog strip and the entries section can
            swap order on phones. On mobile the schedule (entries) sits directly
            under the collapsed stats; the dog strip drops below the first fold.
            Desktop keeps source order (dog strip above entries) — INTENT.md
            Exhibitor: "this respects my time". gap-8 == the prior space-y-8. */}
          <div className="flex flex-col gap-8">
            {/* A reload that failed while entries are already on screen. The
              list below stays readable; this only offers the retry. */}
            {isError && (
              <EntriesLoadErrorCard
                variant="inline"
                refreshing={refreshing}
                onRetry={refreshEntries}
              />
            )}
            {/* MYK9-2988: a compact header, not a card. On a show day the greeting steps aside and
              "Enter a Show" drops to an outline button, so the show-day card below carries the one
              filled action. Without a show today, "Enter a Show" stays the filled primary. */}
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
                  My Shows
                </h1>
                {!showDayActive && (
                  <DashboardGreeting
                    firstName={firstName}
                    className="mt-0.5 text-base font-medium text-muted-foreground"
                  />
                )}
              </div>
              <Button
                variant={showDayActive ? 'outline' : 'default'}
                onClick={() => navigate('/shows')}
                className={`min-h-[44px] shrink-0 ${showDayActive ? 'border-primary bg-background text-primary' : ''}`}
              >
                <CalendarIcon className="mr-2 hidden h-4 w-4 sm:block" />
                Enter a Show
              </Button>
            </div>

            {/* Today's dog, class and time, with the one filled "Go to show day" action. Renders
              nothing when no show is today. This is the surface an entered exhibitor lands on,
              since HomeRedirect keeps them off Home (where the banner also mounts). */}
            <ShowTodayCard items={todayCardItems} />
            <FinishSetupLine />
            <DrawRequestsCard draw={drawRequests} />

            {/* First-run zero-state: a brand-new exhibitor with no entries would
              otherwise see all-zero stat cards, an empty dog-strip gap, and an
              empty tab — noise that reads as a data-entry chore. Suppress the
              whole stack and present one calm, adaptive call-to-action instead.
              INTENT: Exhibitor first run must feel frictionless ("respects my
              time"), never like a form to fill. */}
            {entriesPresentation === 'identity-pending' ||
            entriesPresentation === 'identity-missing' ? (
              /* We do not know whose entries these are yet, so the empty list
                 below proves nothing. Rendering FirstRunZeroState here told an
                 exhibitor on a cold offline boot that they had never entered a
                 show, with their entries sitting in IndexedDB. */
              <EntriesIdentityPendingCard
                onRetry={refreshEntries}
                refreshing={refreshing}
                identityState={identityState === 'missing' ? 'missing' : 'unresolved'}
              />
            ) : entriesPresentation === 'unconfirmed-empty' && !waitlistSurface.hasPositions ? (
              /* `!isLoading` matters: `source` starts unconfirmed because a read
                 that has not happened has confirmed nothing, so without it the
                 first paint of every load claims we could not reach the
                 server. */
              /* An EMPTY read the server never confirmed. `FirstRunZeroState`
                 below says "Welcome! Let's get you set up" — a claim about this
                 exhibitor's whole standing, made from rows nobody confirmed.
                 The per-show notice cannot cover it, because there is no show
                 group to hang it on (MYK9-629 round 1). */
              /* NOT `EntriesLoadErrorCard`: its copy promises "Your saved
                 information is still here", which over an empty list is false,
                 and this is not an error state at all — `isError` is false and
                 `error` is null, because a successful offline read that
                 returned zero rows is a success (MYK9-629 round 2). The notice
                 carries the same Retry without the claim. */
              <UnconfirmedReadNotice
                headline={UNCONFIRMED_EMPTY_HEADLINE}
                detail={UNCONFIRMED_EMPTY_DETAIL}
                onRetry={refreshEntries}
                refreshing={refreshing}
              />
            ) : entriesPresentation === 'confirmed-empty' &&
              !waitlistSurface.hasPositions &&
              !drawRequests.mayHaveRequests ? (
              /* `entries.length === 0` is not the same as "no standing". An
                 exhibitor can hold a `waitlist_entries` row with no entry row
                 at all, and "Welcome! Let's get you set up" printed above a
                 live #1 position is the same contradiction MYK9-417 is about,
                 one branch up. */
              <FirstRunZeroState hasDogs={hasDogs} onAddDog={dialogs.openAddDog} />
            ) : (
              <>
                {/* A wait-list-only exhibitor skips this: an empty dog strip is
                  the noise FirstRunZeroState exists to suppress, and they have
                  no entries to summarise. Money owed is stated per show on each
                  show card, never added up here (MYK9-2030).
                  The filter section below still renders for them, so the
                  filters keep working and every filter that hides their
                  position still explains itself — the alternative was a blank
                  page under `?status=accepted`. */}
                {entries.length > 0 && (
                  <MyEntriesOverview
                    moneyWarning={
                      balanceSummary.kind === 'unknown' ||
                      (balanceSummary.unresolvedShowIds?.length ?? 0) > 0
                    }
                    dogs={visibleDogs as OverviewDog[]}
                    entries={entries}
                    showDogStrip={!isWide}
                    onAddDog={dialogs.openAddDog}
                  />
                )}

                {/* Entries section — order-1 on mobile puts the primary filters directly
                  below the hero/today context, while the dog strip remains secondary.
                  Desktop keeps source order (dogs, entries). */}
                <div data-testid="entries-filter-section" className="space-y-8 max-[720px]:order-1">
                  {/* The scope note says this count is all-time. */}
                  {/* Also the focus fallback after leaving a class (MYK9-658). */}
                  <MyShowsListHeading />

                  {/* Inbound scope from My Payments' Receipt link. Sits above
                    the filters, not inside the list: it describes the whole
                    set the filters are narrowing, and it must stay on screen
                    when the exhibitor changes a filter. */}
                  <EntryScopeBanner
                    scopeMatch={scopeMatch}
                    totalCount={entries.length}
                    onClearScope={clearScope}
                  />

                  {/* Two composable filter axes (When, Status). Shown from the third show or when a
                    filter is narrowing the list; once shown it stays for the mount (MYK9-1286). */}
                  {showFilterStrip && filterStrip}

                  <div className="space-y-4">
                    {/* Changing a filter changes the list silently for a
                      screen reader — the visible count sits up in the strip
                      that was just left. Announce what the new filter
                      produced. */}
                    <p className="sr-only" role="status" aria-live="polite">
                      {filteredResultAnnouncement}
                    </p>
                    {/* One column at every width (modules/, MYK9-482 D10, MYK9-1447): today's show, then
                      upcoming shows with their entries inline, then a collapsed Past shows section. */}
                    <MyShowsList
                      emptyState={
                        filteredEntries.length === 0 &&
                        waitlistSurface.allowEmptyState &&
                        !holdsBackUnfilteredEmptyState(
                          drawRequests,
                          selectedTab,
                          selectedStatus
                        ) ? (
                          <EntriesEmptyState
                            selectedTab={selectedTab}
                            selectedStatus={selectedStatus}
                            onSwitchTab={setSelectedTab}
                          />
                        ) : null
                      }
                      filteredEntries={filteredEntries}
                      allOrders={entries}
                      now={listNow}
                      source={entriesSource}
                      selectedStatus={selectedStatus}
                      selfCheckinByClassId={selfCheckinByClassId}
                      seenResultReleaseKeys={reveal.seenResultReleaseKeys}
                      onCheckInDay={dialogs.checkInClassesForDay}
                      onOpenCheckIn={dialogs.openCheckIn}
                      onOpenEdit={dialogs.openEdit}
                      onLeaveClass={dialogs.openLeaveClass}
                      onClassChanged={refreshEntries}
                      onOpenReceipts={(group, moneyKind) =>
                        dialogs.openReceipt(group.orders, moneyKind)
                      }
                      onResultRevealClick={reveal.openResultReveal}
                    />
                    {selectedStatus === 'waitlist' && waitlistSection}
                  </div>
                </div>
              </>
            )}

            {/* Wait List Queue. Part of the filtered surface, not page
              furniture: `waitlistSurface` decides when it renders, so the
              Waitlist chip's count, this section and the empty state below
              always answer from the same rule (MYK9-417). It sits outside
              the entries branch on purpose — `add_to_waitlist` can queue a
              dog with no entry row at all, so an exhibitor whose only
              standing on this page is a wait-list position still sees it. */}
            {selectedStatus !== 'waitlist' && waitlistSection && (
              /* order-4 keeps the phone stack as it was when this section hung
                 off the bottom of the page: entries (1), balance (2), dogs (3),
                 wait list (4). Its siblings carry explicit orders, so an
                 unordered flex child would default to 0 and jump to the top. */
              <div className="max-[720px]:order-4">{waitlistSection}</div>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <>
      {/* The receipt half of an inbound `?orderId=` link: the amount, date and
        reference the exhibitor came here for.

        Mounted here, OUTSIDE `renderBody()`, because all three of its branches
        can be the one an arriving exhibitor sees. A cold or offline boot is the
        loading skeleton; a failed first load with nothing cached is the error
        card; a not-yet-replicated order is the zero state. Those are precisely
        the cases `useDeepLinkedReceiptOrder` exists to serve — the payment read
        is keyed off the URL and RLS-scoped by the session, not by
        `databaseUserId` or by the entries query — so a mount inside any single
        branch is invisible in the states that matter most. It renders nothing
        without an `?orderId=`, so the ordinary visit is untouched. */}
      {/* One container for the My Shows / My Dogs tabs, the receipt panel and the body, so all
        three line up. */}
      <div className="container mx-auto max-w-7xl space-y-6 bg-background px-6 py-6">
        <BrowseTabs>
          <ScopedPaymentSummary viewerId={user?.id ?? null} />
          {renderBody()}
        </BrowseTabs>
      </div>

      <MyEntriesDialogGroup
        user={user}
        checkInDialog={dialogs.checkInDialog}
        onCloseCheckIn={dialogs.closeCheckIn}
        onUpdateCheckInStatus={dialogs.submitCheckInStatus}
        editDialog={dialogs.editDialog}
        onCloseEdit={dialogs.closeEdit}
        onEntryUpdated={dialogs.entryUpdated}
        receiptDialog={dialogs.receiptDialog}
        onCloseReceipt={dialogs.closeReceipt}
        leaveClassDialog={dialogs.leaveClassDialog}
        onCloseLeaveClass={dialogs.closeLeaveClass}
        resultRevealModel={reveal.resultRevealModel}
        onCloseResultReveal={reveal.closeResultReveal}
        onResultRevealSeen={reveal.markSeen}
        addDogOpen={dialogs.addDogOpen}
        onCloseAddDog={dialogs.closeAddDog}
        currentUserPersonId={currentUserPersonId}
      />
    </>
  );
};

export default MyEntriesPage;
