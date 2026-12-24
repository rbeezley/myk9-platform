/**
 * The exhibitor's dogs at one show, with every action My Shows offers on a class (MYK9-3365).
 *
 * INTENT: one entry-action surface in two places. This reads the same entries as My Shows,
 * narrowed to one show, and opens the same dialogs. No rule is decided here.
 *
 * @module components/shows/tabs/showEntries/ShowDogEntries
 */

import { ViewSwitch } from '@/components/common/ViewSwitch';
import { useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useAuthContext } from '@/hooks/useAuthContext';
import { useEntriesPersonId } from '@/hooks/useEntriesPersonId';
import { useDogStoreCompat } from '@/hooks/useDogStoreCompat';
import { useSelfCheckinMap } from '@/hooks/queries/useSelfCheckinEnabled';
import { usePaperClaims } from '@/features/at-show/usePaperClaims';
import { AddToCalendarDialog } from '@/features/calendar-subscribe';
import { formatShortCalendarDate } from '@/lib/format/dates';
import { leaveClassTarget } from '@/pages/MyEntriesPage/modules/classRowView';
import { useMyEntriesDialogs } from '@/pages/MyEntriesPage/modules/useMyEntriesDialogs';
import { useResultReveal } from '@/pages/MyEntriesPage/modules/useResultReveal';
import { MyEntriesDialogGroup } from '@/pages/MyEntriesPage/modules/MyEntriesDialogs';
import { EntriesLoadErrorCard } from '@/pages/MyEntriesPage/modules/EntriesLoadErrorCard';
import { EntriesLoadingSkeleton } from '@/pages/MyEntriesPage/modules/EntriesLoadingSkeleton';
import { UnconfirmedReadNotice } from '@/pages/MyEntriesPage/modules/UnconfirmedReadNotice';
import { MyShowActionsMenu } from '@/pages/MyEntriesPage/modules/MyShowActionsMenu';
import { ShowStatusLine } from '@/pages/MyEntriesPage/modules/ShowStatusLine';
import { useTodayClock } from '@/pages/MyEntriesPage/modules/useTodayClock';
import { UnresolvedBalanceStrip } from '@/pages/MyEntriesPage/modules/UnresolvedBalanceStrip';
import { useEntryCloseNow } from '@/pages/MyEntriesPage/modules/useEntryCloseNow';
import { useMyShowJudges } from '@/pages/MyEntriesPage/modules/useMyShowJudges';
import {
  groupEntriesByShow,
  indexOrdersById,
  type MyShowClass,
  type MyShowDog,
} from '@/pages/MyEntriesPage/modules/groupEntriesByShow';
import { buildDayCheckInContext, trialDayState } from '@/pages/MyEntriesPage/modules/dayCheckIn';
import { MY_SHOWS_LIST_HEADING_ID } from '@/pages/MyEntriesPage/modules/dogCardAnchor';
import { deriveMyEntryCardState } from '@/pages/MyEntriesPage/modules/myEntryCardState';
import {
  deriveShowMoneyState,
  refundNotesByClass,
  refundNotesByDog,
} from '@/pages/MyEntriesPage/modules/showMoneyState';
import { TodayPanel } from '@/pages/MyEntriesPage/modules/TodayPanel';
import { buildTodayPanel } from '@/pages/MyEntriesPage/modules/myShowsToday';
import { ShowDogCard } from './ShowDogCard';
import { ShowDayClassActions } from './ShowDayClassActions';
import { useShowEntriesViewChoice } from './useShowEntriesViewChoice';
import { useShowDogData } from './useShowDogData';
import { useShowWaitlist } from './useShowWaitlist';
import { EntrySummaryPanel } from './EntrySummaryPanel';
import { isBeforeShowDays, summarizeEntries } from './entrySummary';
import {
  hasOpenWaitlistOffer,
  isOpenOfferOnly,
} from '@/pages/MyEntriesPage/modules/ownEntryVisibility';
// The class status and money lines are My Shows' own, so are their styles.
import '@/styles/myk9-my-shows.css';

export interface ShowDogEntriesProps {
  showId: string;
  /** The day-by-day view (`WhereToBe`), given each row's class actions. */
  byDay: (renderActions: (entryId: string) => ReactNode) => ReactNode;
  /** The wait list notice, kept below the Today panel. */
  notice?: ReactNode;
  /** Set on a move-up destination row, keyed by entry id. */
  movedUpFromByEntryId: ReadonlyMap<string, string>;
  /** Changes when the page's own entries for this show do. */
  pageRevision: string;
}

const ENTRY_VIEWS = [
  { id: 'dog', label: 'By dog' },
  { id: 'day', label: 'By day' },
] as const;

/**
 * A moved dog's old row is not a class it holds: drop it when a live one survives, as the tab
 * badge does (MYK9-387). Only the listed rows; money still reads the whole orders.
 */
function withoutMovedSources(dog: MyShowDog): MyShowDog {
  const live = dog.classes.filter(cls => cls.entryStatusKind !== 'moved');
  return live.length > 0 ? { ...dog, classes: live } : dog;
}

export function ShowDogEntries({
  showId,
  byDay,
  notice,
  movedUpFromByEntryId,
  pageRevision,
}: ShowDogEntriesProps) {
  const { user } = useAuthContext();
  const data = useShowDogData(showId, pageRevision);
  const { entries, source, isLoading, isError, refreshing, refreshEntries } = data;
  const { places: waitlistPlaces, error: waitlistError } = useShowWaitlist(showId);
  const orders = useMemo(() => entries.filter(e => e.showId === showId), [entries, showId]);
  // An offer's unpaid row is not a class held (My Shows owns it); money still reads every order.
  const group = useMemo(
    () => groupEntriesByShow(orders.filter(order => !isOpenOfferOnly(order.classes)))[0],
    [orders]
  );
  // As on My Shows: entry-close wakes, plus a clock that follows the day over (MYK9-2988).
  const todayNow = useTodayClock();
  const closeNow = useEntryCloseNow(orders, true);
  const now = closeNow.getTime() > todayNow.getTime() ? closeNow : todayNow;
  const classes = useMemo(() => group?.dogs.flatMap(dog => dog.classes) ?? [], [group]);
  const selfCheckinByClassId = useSelfCheckinMap(
    useMemo(
      () => [...new Set(classes.filter(c => !c.isScored).flatMap(c => c.classId ?? []))],
      [classes]
    )
  );
  const judgeByClassId = useMyShowJudges(
    useMemo(() => [{ showId, classIds: classes.flatMap(c => c.classId ?? []) }], [showId, classes])
  );
  const { paperClassIds } = usePaperClaims([showId]);

  const ownerId = useEntriesPersonId() ?? '';
  const { dogs } = useDogStoreCompat();
  const photoByDogId = useMemo(() => new Map(dogs.map(dog => [dog.id, dog.imageUrl])), [dogs]);

  const dialogs = useMyEntriesDialogs({
    updateEntryCheckIn: data.updateEntryCheckIn,
    refreshEntries,
  });
  const reveal = useResultReveal(orders);
  const [calendarOpen, setCalendarOpen] = useState(false);

  const hasClassToday = classes.some(
    cls =>
      cls.status === 'entered' && trialDayState(cls.trialDate, cls.trialTimezone, now) === 'today'
  );
  const [view, chooseView] = useShowEntriesViewChoice(showId, hasClassToday);
  // The one show-day panel My Shows draws, built from this show alone.
  const today = useMemo(
    () => buildTodayPanel(group ? [group] : [], now, selfCheckinByClassId),
    [group, now, selfCheckinByClassId]
  );

  // What the rows of both views share.
  const rowsOf = (shown: NonNullable<typeof group>) => {
    const checkInContext = buildDayCheckInContext(shown, now, selfCheckinByClassId);
    const money = deriveShowMoneyState(orders, now, source);
    const orderStates = shown.orders.map(order => ({
      order,
      state: deriveMyEntryCardState(order, now, selfCheckinByClassId),
    }));
    const editableOrders = orderStates.filter(s => s.state.canEdit).map(s => s.order);
    const entryWindowText =
      editableOrders.length > 0 && shown.entryCloseDate
        ? `Change entries through ${formatShortCalendarDate(shown.entryCloseDate)}`
        : !checkInContext.isPastShow && orderStates.some(s => s.state.canRequestPostDeadlineHelp)
          ? 'Entries closed'
          : null;
    const ordersById = indexOrdersById(shown);
    const row = {
      showId,
      checkInContext,
      showTrialNumber: new Set(classes.map(c => c.trialNumber).filter(Boolean)).size > 1,
      seenResultReleaseKeys: reveal.seenResultReleaseKeys,
      editableOrderIds: new Set(editableOrders.map(order => order.id)),
      onOpenCheckIn: dialogs.openCheckIn,
      onEditEntry: dialogs.openEdit,
      onOpenReceipt: (order: (typeof orders)[number]) => dialogs.openReceipt(order, money.kind),
      onClassChanged: refreshEntries,
      onResultRevealClick: reveal.openResultReveal,
    };
    return { checkInContext, money, editableOrders, entryWindowText, ordersById, row };
  };
  const shared = group ? rowsOf(group) : null;
  const leaveClass = (dog: MyShowDog, cls: MyShowClass, classWhen: string) =>
    dialogs.openLeaveClass(leaveClassTarget(dog, cls, classWhen, showId));

  const renderDayActions = (entryId: string) => {
    if (!group || !shared) return null;
    const { ordersById, row } = shared;
    for (const dog of group.dogs.map(withoutMovedSources)) {
      const cls = dog.classes.find(one => one.id === entryId);
      if (!cls) continue;
      return (
        <ShowDayClassActions
          {...row}
          cls={cls}
          dogName={dog.dogName}
          dogClassIds={new Set(dog.classes.flatMap(one => one.classId ?? []))}
          order={ordersById[cls.orderId]}
          judgeName={cls.classId ? judgeByClassId[cls.classId] : undefined}
          onCheckInClass={one => dialogs.checkInClassesForDay(dog, [one])}
          onLeaveClass={(one, classWhen) => leaveClass(dog, one, classWhen)}
        />
      );
    }
    return null;
  };

  // The account read failed, or holds nothing for this show.
  const loadProblem = () =>
    isError ? (
      <EntriesLoadErrorCard
        variant={group ? 'inline' : 'page'}
        refreshing={refreshing}
        onRetry={refreshEntries}
      />
    ) : (
      <p className="text-sm text-muted-foreground">
        Your class actions are not available here yet.{' '}
        <Link to="/exhibitor/entries" className="font-medium text-primary hover:underline">
          Open My Shows
        </Link>
      </p>
    );

  const renderDogs = () => {
    if (isLoading) return <EntriesLoadingSkeleton />;
    if (!group || !shared) return loadProblem();

    const { checkInContext, money, editableOrders, entryWindowText, ordersById, row } = shared;
    const moneyUnknown = money.kind === 'unknown';
    const refunds = refundNotesByDog(group.orders, source);
    const classRefunds = refundNotesByClass(group.orders, source);

    // An unpaid offer is not a submitted class, and its fee is not in the orders' money.
    const offerOpen =
      hasOpenWaitlistOffer(orders) || waitlistPlaces.some(place => place.status === 'offered');
    const summary =
      !group.isShowCancelled && isBeforeShowDays(classes, now)
        ? summarizeEntries(
            classes,
            waitlistPlaces.length,
            offerOpen ? 'offer-open' : waitlistError ? 'unknown' : money.kind
          )
        : null;

    return (
      <div className="space-y-4">
        {summary && <EntrySummaryPanel summary={summary} />}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <ShowStatusLine
              money={money}
              orders={orders}
              showId={showId}
              isPastShow={checkInContext.isPastShow}
              entryWindowText={entryWindowText}
              awayFromMyShows
            />
          </div>
          <MyShowActionsMenu
            showId={showId}
            showName={group.showName}
            isShowUnreadable={group.isShowUnreadable}
            isShowHidden={group.isShowHidden}
            hasEditableOrders={editableOrders.length > 0}
            hasOrders={group.orders.length > 0}
            isPastShow={checkInContext.isPastShow}
            onShowPage
            onOpenEdit={() => dialogs.openEdit(editableOrders)}
            onOpenReceipts={() => dialogs.openReceipt(group.orders, money.kind)}
            onAddToCalendar={() => setCalendarOpen(true)}
          />
        </div>
        {isError && loadProblem()}
        {money.kind === 'unresolved' && <UnresolvedBalanceStrip dueDogNames={money.dueDogNames} />}
        {moneyUnknown && (
          <UnconfirmedReadNotice detail="Payment amounts are hidden until we can confirm them." />
        )}
        {group.dogs.map(withoutMovedSources).map(dog => (
          <ShowDogCard
            key={dog.dogId}
            dog={dog}
            imageUrl={photoByDogId.get(dog.dogId)}
            dayCheckInInPanel={today.dayCheckInKeys.has(`${showId}:${dog.dogId}`)}
            allOrders={orders}
            ordersById={ordersById}
            isShowCancelled={group.isShowCancelled}
            moneyUnknown={moneyUnknown}
            refundNote={refunds[dog.dogId]}
            classRefunds={classRefunds}
            judgeByClassId={judgeByClassId}
            paperClassIds={paperClassIds}
            movedUpFromByEntryId={movedUpFromByEntryId}
            row={row}
            onCheckInDay={dialogs.checkInClassesForDay}
            onLeaveClass={leaveClass}
          />
        ))}
        {calendarOpen && (
          <AddToCalendarDialog
            open={calendarOpen}
            onOpenChange={setCalendarOpen}
            showId={showId}
            showName={group.showName}
          />
        )}
      </div>
    );
  };

  return (
    // The leave dialog puts focus back here when the row it came from is gone (By day has no
    // dog card to return to).
    <div
      id={MY_SHOWS_LIST_HEADING_ID}
      tabIndex={-1}
      role="group"
      aria-label="Your entries"
      className="space-y-4 focus:outline-none"
      data-testid="show-my-entries"
    >
      <TodayPanel
        model={today}
        onCheckIn={dialogs.checkInClassesForDay}
        onShowPage
        isConfirmed={data.isCurrentRead}
        lastConfirmedAt={data.lastConfirmedAt}
        onRefresh={refreshEntries}
        isSavingCheckIn={data.isSavingCheckIn}
        seenResultReleaseKeys={reveal.seenResultReleaseKeys}
        onResultRevealClick={reveal.openResultReveal}
      />
      {notice}
      <ViewSwitch
        label="How to list your entries"
        options={ENTRY_VIEWS}
        value={view}
        onChange={chooseView}
      />

      {view === 'day' ? (
        <>
          {/* By day keeps its schedule, and says why a row has no actions. */}
          {!isLoading && (isError || !group) && loadProblem()}
          {byDay(renderDayActions)}
        </>
      ) : (
        renderDogs()
      )}

      {/* Outside the view switch so a dialog never unmounts under the exhibitor. */}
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
        currentUserPersonId={ownerId}
      />
    </div>
  );
}
