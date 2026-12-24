/**
 * One show on My Shows: a header, one status line, the strips that need attention, then one dog
 * card per dog.
 *
 * Money is deliberately quiet here. The status line (`ShowStatusLine`) says "Paid" (or, with no
 * payment behind it, "Nothing due now"), or "Waiting on payment" with the amount as text; the
 * Finish paying button lives once, in Needs your attention (MYK9-3294). A refund is a note on the
 * dog it touched. No payment chip renders anywhere on this page (exhibitor-money-on-exception).
 *
 * @module MyEntriesPage/modules/MyShowGroup
 */

import { isResultFinal } from '@myk9/core';
import { leaveClassTarget } from './classRowView';
import React from 'react';
import { Link } from 'react-router-dom';
import { Check } from 'lucide-react';
import { Collapsible, CollapsibleContent } from '@/components/ui/collapsible';
import { Button } from '@/components/ui/button';
import { ResultsPublicPrompt } from '@/components/preferences/ResultsPublicPrompt';
import { AddToCalendarDialog } from '@/features/calendar-subscribe';
import { formatShortCalendarDate } from '@/lib/format/dates';
import { buildVenueMapsUrls, formatVenueAddress } from '@/utils/venueMaps';
import type { ResultCardModel } from '@/features/result-card';
import { EntryStatus } from '@/types/show-registration-types';
import type { UserEntriesSource } from '@/services/database/entries';
import { hasRunToday } from './todayCheckIn';
import { buildDayCheckInContext, trialDayState } from './dayCheckIn';
import { deriveShowCountdown } from './myShowCountdown';
import { MyShowAddressLine } from './MyShowAddressLine';
import type { JudgeByClassId } from './useMyShowJudges';
import { indexOrdersById, type MyShowClass, type MyShowDog } from './groupEntriesByShow';
import type { MyShowGroup as MyShowGroupModel } from './groupEntriesByShow';
import { MyShowActionsMenu } from './MyShowActionsMenu';
import { MyShowRowTrigger } from './MyShowRowTrigger';
import { MyShowRowLinks } from './MyShowRowLinks';
import { MyShowDogCard } from './MyShowDogCard';
import { MyShowDogLines } from './MyShowDogLines';
import { findResultsPromptTarget } from './firstResultsPromptClass';
import { isOpenOfferOnly } from './ownEntryVisibility';
import { ShowStatusLine } from './ShowStatusLine';
import type { LeaveClassTarget, MyEntry } from './my-entries-types';
import { deriveMyEntryCardState } from './myEntryCardState';
import { formatShowHeaderDateRange } from './myShowHeaderFormat';
import {
  derivePaidStrip,
  hasSeenPaidStrip,
  markPaidStripSeen,
  paidStripHeadline,
  type PaidStripPayment,
} from './paidStripSeen';
import {
  deriveShowMoneyState,
  refundNotesByClass,
  refundNotesByDog,
  type ShowMoneyKind,
} from './showMoneyState';
import { UnresolvedBalanceStrip } from './UnresolvedBalanceStrip';
import { UnconfirmedReadNotice } from './UnconfirmedReadNotice';

export interface MyShowGroupProps {
  group: MyShowGroupModel;
  /**
   * The show's FULL, unfiltered order set — always at least `group.orders`.
   * Used to detect partial check-in lists and keep paid confirmation totals and dog
   * names never shift under the When/Status filters (MYK9-804). Everything
   * else on this card renders from `group`, which still reflects the active
   * filters.
   */
  allOrders: MyEntry[];
  /**
   * The My Payments ledger (`useMyPayments`), `undefined` until it loads. The
   * paid strip speaks only for class rows a settled online order in it covers,
   * and quotes that order's amount and date (MYK9-1275).
   */
  onlinePayments: readonly PaidStripPayment[] | undefined;
  /**
   * Where the rows came from. Handed straight to `deriveShowMoneyState` and
   * read for nothing else here: this component renders money from `money.kind`
   * alone, which is what stops a fourth strip growing its own gate
   * (MYK9-629 restructure 1).
   */
  source: UserEntriesSource;
  /** Captured once per render pass by the list; never `new Date()` inline. */
  now: Date;
  selfCheckinByClassId?: Record<string, boolean> | undefined;
  /** classId -> judge name; a class missing here has no judge we know of. */
  judgeByClassId?: JudgeByClassId | undefined;
  /** MYK9-1970: classes scored on paper, which say so beside their running order. */
  paperClassIds?: ReadonlySet<string> | undefined;
  seenResultReleaseKeys: Set<string>;
  /** The one class (MYK9-1944) whose show block asks the results-public question (MYK9-2386). */
  resultsPromptClassId?: string | null | undefined;
  /** See MyShowsList: dogs whose day check-in the Today panel offers. */
  dayCheckInInPanel?: ReadonlySet<string> | undefined;
  onCheckInDay: (dog: MyShowDog, classes: MyShowClass[]) => void;
  onOpenCheckIn: (order: MyEntry, cls: MyShowClass) => void;
  /** One editable order opens directly; several open the picker (design D9). */
  onOpenEdit: (orders: MyEntry[]) => void;
  /** The group's money state travels with the open, so the orders chooser
   * states amounts from the same one derivation this card does. */
  onOpenReceipts: (group: MyShowGroupModel, moneyKind: ShowMoneyKind) => void;
  /** MYK9-631 AC3: a row verb, so it travels to the class row that owns it. */
  onLeaveClass: (target: LeaveClassTarget) => void;
  /** Re-read the entries after a class change request is sent or taken back. */
  onClassChanged?: (() => void | Promise<void>) | undefined;
  onResultRevealClick?: ((model: ResultCardModel) => void) | undefined;
  /** The show's wait-list places and draw entries, under its dogs, and their row facts (step 5). */
  standing?: { node: React.ReactNode; notes: readonly string[] } | undefined;
  /**
   * An upcoming row that opens in place. `compact` lists one line per dog; off keeps the full
   * cards (a viewer who manages shows, MYK9-3433 step 4b).
   */
  disclosure?:
    | { open: boolean; onOpenChange: (open: boolean) => void; compact?: boolean | undefined }
    | undefined;
}

export const MyShowGroupCard: React.FC<MyShowGroupProps> = ({
  group,
  allOrders,
  onlinePayments,
  source,
  now,
  selfCheckinByClassId,
  judgeByClassId,
  paperClassIds,
  seenResultReleaseKeys,
  resultsPromptClassId,
  dayCheckInInPanel,
  onCheckInDay,
  onOpenCheckIn,
  onOpenEdit,
  onOpenReceipts,
  onLeaveClass,
  onClassChanged,
  onResultRevealClick,
  standing,
  disclosure,
}) => {
  const [calendarOpen, setCalendarOpen] = React.useState(false);
  // Strips dismissed in this render pass. The stored marker survives a reload;
  // this set is what removes the strip immediately, and it also covers the
  // browser where `localStorage` throws.
  const [dismissed, setDismissed] = React.useState<Set<string>>(() => new Set());

  const ordersById = React.useMemo(() => indexOrdersById(group), [group]);
  const checkInContext = React.useMemo(
    () => buildDayCheckInContext(group, now, selfCheckinByClassId),
    [group, now, selfCheckinByClassId]
  );
  const { isPastShow } = checkInContext;
  const dogs = [...group.dogs].sort(
    (a, b) => Number(hasRunToday(b, now)) - Number(hasRunToday(a, now))
  );
  const resultsPrompt = findResultsPromptTarget(group, resultsPromptClassId);
  // The show's FULL order set, never the filtered rows: Needs your attention quotes the balance
  // from every order of the show, so the card must quote the same figure under any filter.
  const money = deriveShowMoneyState(allOrders, now, source);
  const moneyUnknown = money.kind === 'unknown';

  const refunds = refundNotesByDog(group.orders, source);
  const classRefunds = refundNotesByClass(group.orders, source);
  // The paid strip quotes a dollar amount and a date, so it is money under the
  // same gate — `derivePaidStrip` is skipped outright rather than rendered and
  // hidden, so there is no figure in the tree to leak.
  const paidStrip = moneyUnknown
    ? null
    : derivePaidStrip(
        allOrders,
        now,
        paymentId => hasSeenPaidStrip(paymentId) || dismissed.has(paymentId),
        onlinePayments
      );

  const orderStates = group.orders.map(order => ({
    order,
    state: deriveMyEntryCardState(order, now, selfCheckinByClassId ?? {}),
  }));
  const editableOrders = orderStates.filter(({ state }) => state.canEdit).map(({ order }) => order);
  const editableOrderIds = new Set(editableOrders.map(order => order.id));
  // INTENT: an exhibitor whose editing window has closed must not face a
  // silent card. Once no order is still editable, a show that holds an order
  // past its close date offers the show team instead of nothing — the same
  // destination the pre-MYK9-482 card used, never a second messaging surface.
  // `canEdit` and `canRequestPostDeadlineHelp` are exhaustive over an order
  // whose status is still editable, and both now read the same inclusive
  // calendar-day rule, so the header always offers one of the two.
  const needsPostDeadlineHelp =
    !isPastShow &&
    editableOrders.length === 0 &&
    orderStates.some(({ state }) => state.canRequestPostDeadlineHelp);
  // The show's one entry window line, said once on the card (MYK9-3294).
  const entryWindowText =
    editableOrders.length > 0 && group.entryCloseDate
      ? `Change entries through ${formatShortCalendarDate(group.entryCloseDate)}`
      : needsPostDeadlineHelp
        ? 'Entries closed'
        : null;

  // A show day is a day on which one of the exhibitor's entered classes runs, in
  // that trial's own zone (never the browser's). The page's Today panel is the way
  // into Ringside (MYK9-3294); the card only says when a day is still unknown.
  const enteredDayStates = group.dogs.flatMap(dog =>
    dog.classes
      .filter(cls => cls.status === 'entered')
      .map(cls => trialDayState(cls.trialDate, cls.trialTimezone, now))
  );
  const canShowToday = !isPastShow && !!group.showId;
  const hasClassToday = canShowToday && enteredDayStates.includes('today');
  // A class whose trial has not replicated has no known day, so "no class
  // today" is not a fact: say so rather than show nothing (MYK9-1557).
  // A show she cannot read has no trial dates to wait for; its classes already
  // say "Class not published yet", so the strip stays quiet there.
  const hasUnknownDayClass =
    canShowToday &&
    !group.isShowUnreadable &&
    !hasClassToday &&
    enteredDayStates.includes('unknown');
  const countdown = isPastShow ? null : deriveShowCountdown(group.dogs, now);

  const street = group.location.street?.trim() ?? '';
  const mapAddress = formatVenueAddress([
    group.location.venue,
    group.location.city,
    group.location.state,
  ]);
  const directionsUrl = !street && mapAddress ? buildVenueMapsUrls(mapAddress).directionsUrl : null;
  const placeLabel = [group.location.city, group.location.state].filter(Boolean).join(', ');
  const dateRange = formatShowHeaderDateRange(group.showDate, group.showEndDate);
  // Two trials on one day are only distinguishable by number; a show that only
  // ever ran one trial does not need the word on every row.
  const showTrialNumber =
    new Set(group.dogs.flatMap(dog => dog.classes.map(cls => cls.trialNumber).filter(Boolean)))
      .size > 1;

  const showPageOpens = group.showId !== '' && !group.isShowUnreadable;
  // A class running today in its trial's zone keeps its card and check-in, even when the
  // browser's clock still files the show as upcoming.
  const compactDogs = Boolean(disclosure?.compact) && showPageOpens && !hasClassToday;
  const actionsMenu = (
    <MyShowActionsMenu
      showId={group.showId}
      showName={group.showName}
      isShowUnreadable={group.isShowUnreadable}
      isShowHidden={group.isShowHidden}
      hasEditableOrders={editableOrders.length > 0}
      hasOrders={group.orders.length > 0}
      isPastShow={isPastShow}
      onOpenEdit={() => onOpenEdit(editableOrders)}
      onOpenReceipts={() => onOpenReceipts(group, money.kind)}
      onAddToCalendar={() => setCalendarOpen(true)}
    />
  );
  const statusLine = (
    <ShowStatusLine
      money={money}
      orders={allOrders}
      showId={group.showId}
      isPastShow={isPastShow}
      entryWindowText={entryWindowText}
    />
  );
  const calendarDialog = calendarOpen && (
    <AddToCalendarDialog
      open={calendarOpen}
      onOpenChange={setCalendarOpen}
      showId={group.showId}
      showName={group.showName}
    />
  );
  const body = (
    <>
      {hasUnknownDayClass && (
        <div className="myk9-entries-strip border-border bg-muted/40 text-muted-foreground">
          <div className="min-w-0">
            <p className="myk9-entries-strip-head">
              Some classes are still waiting on a trial date
            </p>
            <p className="myk9-entries-strip-body">
              We can't tell yet whether you run today. We need the date to tell whether check-in is
              available.
            </p>
          </div>
        </div>
      )}

      {/* INTENT: the exhibitor is not told their entries are gone or wrong —
          only that we could not confirm them just now. Receipts stay reachable
          in the Actions menu above (decision (a)): a receipt records a payment
          already taken, and withholding it is the one thing that makes a real
          payment look lost. */}
      {moneyUnknown && (
        <UnconfirmedReadNotice detail="Payment amounts are hidden until we can confirm them. Receipts, under Actions above, still open." />
      )}

      {money.kind === 'unresolved' && <UnresolvedBalanceStrip dueDogNames={money.dueDogNames} />}

      {paidStrip && (
        <div className="myk9-entries-strip border-success/20 bg-success/10 text-success">
          <div className="min-w-0">
            <p className="myk9-entries-strip-head">
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              {/* Echoes the My Payments row and nothing more: no dog names and
                  no class count, which a refund or a partly fulfilled checkout
                  makes false against the gross charge (MYK9-1275). */}
              {paidStripHeadline(paidStrip.charges)}
            </p>
            <p className="myk9-entries-strip-body">
              {paidStrip.awaitingReview && 'The secretary will review it next. '}
              Receipt sent to your email.{' '}
              <Link
                to="/exhibitor/payments"
                className="inline-flex min-h-[44px] items-center font-medium underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
              >
                See My Payments
              </Link>
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              for (const paymentId of paidStrip.paymentIds) markPaidStripSeen(paymentId);
              setDismissed(prev => {
                const next = new Set(prev);
                for (const paymentId of paidStrip.paymentIds) next.add(paymentId);
                return next;
              });
            }}
            className="min-h-[44px] text-muted-foreground"
          >
            Dismiss
          </Button>
        </div>
      )}

      {/* The show's one results prompt sits in its own block above the dog list,
          never inside a class row (MYK9-2386). One spacing container, so the gap
          exists only when the prompt actually renders: it returns null once the
          exhibitor has answered, offline, or before the profile settles. */}
      <div className="space-y-4">
        {resultsPrompt && group.showId !== '' && (
          <ResultsPublicPrompt
            showId={group.showId}
            dogName={resultsPrompt.dogName}
            className={resultsPrompt.cls.name}
            placement={resultsPrompt.cls.finalPlacement}
            handlerName={resultsPrompt.cls.handler}
            handlerId={resultsPrompt.cls.handlerId}
            ownerId={resultsPrompt.cls.dogOwnerId}
            coOwnerId={resultsPrompt.cls.dogCoOwnerId}
            isReleased={Boolean(resultsPrompt.cls.resultsReleasedAt)}
            isPreliminary={
              !isResultFinal(
                resultsPrompt.cls.resultsReleasedAt,
                resultsPrompt.cls.judgeSignedOffAt
              )
            }
          />
        )}

        {/* An opened upcoming row says each dog in one line; its class tools live on the show page.
            A show whose page cannot open keeps the full cards, so leaving a class stays possible. */}
        {compactDogs ? (
          <MyShowDogLines
            dogs={dogs}
            isShowCancelled={group.isShowCancelled}
            refunds={refunds}
            classRefunds={classRefunds}
          />
        ) : (
          <ul className="space-y-4">
            {dogs.map(dog => (
              <li key={dog.dogId}>
                <MyShowDogCard
                  dog={dog}
                  allOrders={allOrders}
                  judgeByClassId={judgeByClassId}
                  paperClassIds={paperClassIds}
                  ordersById={ordersById}
                  checkInContext={checkInContext}
                  isShowCancelled={group.isShowCancelled}
                  showTrialNumber={showTrialNumber}
                  showId={group.showId}
                  refundNote={refunds[dog.dogId]}
                  classRefunds={classRefunds}
                  moneyUnknown={moneyUnknown}
                  isPendingReview={
                    !isPastShow &&
                    !isOpenOfferOnly(dog.classes) &&
                    dog.entryStatus === EntryStatus.PENDING &&
                    (dog.entryStatusKind ?? 'pending') === 'pending'
                  }
                  seenResultReleaseKeys={seenResultReleaseKeys}
                  dayCheckInInPanel={dayCheckInInPanel}
                  onCheckInDay={onCheckInDay}
                  onOpenCheckIn={onOpenCheckIn}
                  editableOrderIds={editableOrderIds}
                  onEditEntry={order => onOpenEdit([order])}
                  // The show id lives on the GROUP, not the class row, so the target is assembled
                  // here, rather than threading a showId prop through every card and row.
                  onLeaveClass={(leavingDog, cls, classWhen) =>
                    onLeaveClass(leaveClassTarget(leavingDog, cls, classWhen, group.showId))
                  }
                  onClassChanged={onClassChanged}
                  onResultRevealClick={onResultRevealClick}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );

  if (disclosure) {
    return (
      <section aria-labelledby={`show-${group.key}`}>
        <Collapsible open={disclosure.open} onOpenChange={open => disclosure.onOpenChange(open)}>
          <MyShowRowTrigger
            group={group}
            nameId={`show-${group.key}`}
            countdown={countdown}
            dateRange={dateRange}
            placeLabel={placeLabel}
            notes={standing?.notes}
          />
          {statusLine}
          <CollapsibleContent className="text-base">
            <div className="space-y-4 pt-2">
              <MyShowRowLinks
                actionsMenu={actionsMenu}
                showName={group.showName}
                showPageHref={showPageOpens ? `/shows/${group.showId}` : null}
                street={street}
                directionsUrl={directionsUrl}
                mapAddress={mapAddress}
              />
              {body}
              {standing?.node}
            </div>
          </CollapsibleContent>
        </Collapsible>
        {calendarDialog}
      </section>
    );
  }

  return (
    <section aria-labelledby={`show-${group.key}`}>
      <div className="myk9-entries-show-header">
        <div className="min-w-0 flex-1">
          {/* h3: the page's h1 is "My Shows" and the list sits under the "All
              entries" h2, so a show is the third level. */}
          <h3 id={`show-${group.key}`} className="myk9-entries-show-title">
            {group.showName}
          </h3>
          <p className="myk9-entries-show-meta">
            {countdown && <span className="font-semibold text-foreground">{countdown}</span>}
            {dateRange && <span>{dateRange}</span>}
            {placeLabel && !street && (
              <>
                {directionsUrl ? (
                  <a
                    href={directionsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Get directions to ${mapAddress}`}
                    className="inline-flex min-h-[44px] items-center rounded text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                  >
                    {placeLabel}
                  </a>
                ) : (
                  <span>{placeLabel}</span>
                )}
              </>
            )}
          </p>
          {street && <MyShowAddressLine street={street} />}
        </div>

        {/* MYK9-631 AC2: ONE trigger, where four links used to sit. Every item
            behind it is a link or a dialog that already existed — the menu
            collapses the surface, it does not reimplement anything. What is
            NOT here is deliberate: Finish payment stays on the money strip
            below (a status banner keeps its own verb), Dismiss stays on the
            strip it dismisses, and leaving a class is a row verb on the class
            it acts on. */}
        <div className="myk9-entries-show-actions shrink-0">{actionsMenu}</div>
      </div>
      {statusLine}
      {body}
      {standing && <div className="mt-4">{standing.node}</div>}
      {calendarDialog}
    </section>
  );
};
