/**
 * Waitlist Management Page
 *
 * The Waitlist tab of Entry Management: already scoped to one show, so it lists every waiting dog
 * in that show grouped by class (join order), or just a judge-day's classes after "View Wait
 * List" on its card. Offer a spot / remove from the waitlist (MYK9-1004); open offers are tracked
 * and can be withdrawn in the Offered group (MYK9-1001); offers that ran out and were not offered
 * again are listed above it (MYK9-1988).
 */

import React, { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { AlertCircle, ListOrdered } from 'lucide-react';
import { useAuthContext } from '@/hooks/useAuthContext';
import { UserRole } from '@/types/auth-types';
import { ListFilterBar, ListResultLine } from '@/components/list-toolkit';
import { useWaitlistManagementData } from './useWaitlistManagementData';
import { JudgeDayStatsCards } from './JudgeDayStatsCards';
import { WaitlistTable } from './WaitlistTable';
import { WaitlistActionDialog } from './WaitlistActionDialog';
import { OfferedWaitlistTable } from './OfferedWaitlistTable';
import { RunOutOffersNotice } from './RunOutOffersNotice';
import { formatTrialLabel } from './trialLabel';
import { waitListSettingsQueryOptions } from '@/components/shows/waitListSettingsQuery';
import { resolveOfferWindowHours } from '@/lib/format/offerDeadline';
import { getShowWaitlistSettingsHref } from '@/components/shows/showEditRoutes';
import { useEntryWindowTimezone } from '@/hooks/useEntryWindowTimezone';
import { useShowWaitlistState } from '@/hooks/queries/useShowWaitlistState';
import { RunDrawPanel } from '@/components/shows/RunDrawPanel';
import { drawStateKey, readDrawState } from '@/components/shows/drawState';
import { AccessRestrictedState } from './EmptyStates';
import { JudgeCapacityOverview, judgeDayCardId } from '@/components/waitlist/JudgeCapacityOverview';
import { ShowEntryLimitLine } from '@/components/waitlist/ShowEntryLimitLine';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { usePageExportAction } from '@/features/actions/pageEditTarget';
import { exportRowsCsv } from '@/utils/downloadCsv';
import { formatWeekdayMonthDay } from '@/lib/format/dates';
import {
  JUDGE_DAY_PARAM,
  JUDGE_LIMITS_ELEMENT_ID,
} from '@/components/entries/management/entryManagementViews';
import {
  JUDGE_LIMITS_FOCUS_PARAM,
  JUDGE_LIMITS_FOCUS_VALUE,
} from '@/components/entries/management/entryManagementCockpitParams';

interface WaitlistManagementPageProps {
  showId: string;
}

const WaitlistManagementPage: React.FC<WaitlistManagementPageProps> = ({ showId }) => {
  const { hasRole } = useAuthContext();

  const {
    judgeDays,
    isCapacityUnavailable,
    capacityError,
    isOffline,
    selectedJudgeDay,
    waitlistEntries,
    groups,
    spots,
    offers,
    runOutOffers,
    isLoading,
    isProcessing,
    error,
    searchTerm,
    actionDialog,
    retry,
    viewJudgeDay,
    showAllClasses,
    setSearchTerm,
    setActionDialog,
    handleOfferSpot,
    handleRemoveFromWaitlist,
    handleWithdrawOffer,
  } = useWaitlistManagementData(showId);

  // "Entry limits" in the Show tools lands here: scroll to the judge-day limits once they render.
  const [searchParams] = useSearchParams();
  const wantsJudgeLimits = searchParams.get(JUDGE_LIMITS_FOCUS_PARAM) === JUDGE_LIMITS_FOCUS_VALUE;
  const hasJudgeDays = judgeDays.length > 0;
  useEffect(() => {
    if (!wantsJudgeLimits || !hasJudgeDays) return;
    document.getElementById(JUDGE_LIMITS_ELEMENT_ID)?.scrollIntoView?.({ block: 'start' });
  }, [wantsJudgeLimits, hasJudgeDays]);

  // MYK9-3148: "View Waitlist" fills in below every day card, so bring the chosen day's heading
  // into view and focus it (keyboard and screen-reader users land there too).
  // Counts View Waitlist taps, so tapping the already-selected day again scrolls again.
  const [viewRequests, setViewRequests] = useState(0);
  const selectedHeadingRef = useRef<HTMLHeadingElement>(null);
  const selectedKey = selectedJudgeDay
    ? `${selectedJudgeDay.judgeId}|${selectedJudgeDay.showDate}`
    : null;
  useEffect(() => {
    if (!selectedKey) return;
    const heading = selectedHeadingRef.current;
    heading?.scrollIntoView?.({ block: 'start' });
    heading?.focus({ preventScroll: true });
  }, [selectedKey, viewRequests]);

  const returnToCard = () => {
    if (!selectedJudgeDay) return;
    const cardId = judgeDayCardId(selectedJudgeDay.judgeId, selectedJudgeDay.showDate);
    document.getElementById(cardId)?.scrollIntoView?.({ block: 'center' });
    document.getElementById(`${cardId}-view`)?.focus({ preventScroll: true });
  };

  // The Show Desk judge view's "N waiting" lands on one judge-day (MYK9-3662). Applied once per
  // link, so "Show every class" is not undone.
  const linkedJudgeDay = searchParams.get(JUDGE_DAY_PARAM);
  const appliedJudgeDay = useRef<string | null>(null);
  useEffect(() => {
    if (!linkedJudgeDay || appliedJudgeDay.current === linkedJudgeDay) return;
    const [judgeId, showDate] = linkedJudgeDay.split('|');
    if (!judgeId || !showDate) return;
    appliedJudgeDay.current = linkedJudgeDay;
    viewJudgeDay(judgeId, showDate);
  }, [linkedJudgeDay, viewJudgeDay]);

  // The offer dialog states the window the server will give (MYK9-1002).
  const { data: waitListSettings } = useQuery(waitListSettingsQueryOptions(showId));
  const { waitlistState } = useShowWaitlistState(showId);
  const entryZone = useEntryWindowTimezone(showId);
  // The dialog's class: a waiting dog's class card, or the open offer being withdrawn.
  const dialogClass = groups.find(g => g.cls.id === actionDialog.entry?.class_id)?.cls;
  const dialogOffer = offers.find(o => o.id === actionDialog.entry?.id);
  const offerWindow = {
    hours: waitListSettings
      ? resolveOfferWindowHours(waitListSettings.config.waitlistPaymentDeadlineHours)
      : null,
    timezone: dialogClass?.trial?.timezone ?? null,
  };
  const dialogTrialLabel = dialogOffer
    ? formatTrialLabel({ name: dialogOffer.trial_name, date: dialogOffer.trial_date })
    : formatTrialLabel(dialogClass?.trial);

  // Unread (loading or failed) is its own state: no recommendation and no offer until it is known.
  const autoOffer = waitListSettings ? waitListSettings.autoOffer : null;
  // MYK9-3410: once the draw has run, a class's queue is in drawn order. Same read as RunDrawPanel.
  const { data: drawState } = useQuery({
    queryKey: drawStateKey(showId),
    queryFn: () => readDrawState(showId),
    enabled: waitListSettings?.entryMethod === 'random_draw',
  });
  // Null until both reads have answered: the table then claims no order.
  const drawRun = !waitListSettings
    ? null
    : waitListSettings.entryMethod !== 'random_draw'
      ? false
      : drawState
        ? !!drawState.run
        : null;
  const spotByClass = new Map(spots?.classes.map(spot => [spot.classId, spot]));
  const entryById = new Map(waitlistEntries.map(entry => [entry.id, entry]));

  const shownCount = groups.reduce((sum, g) => sum + g.entries.length, 0);

  // One export for the whole page: exactly the rows on screen, class by class.
  usePageExportAction({
    id: 'waitlist',
    enabled: shownCount > 0,
    run: () =>
      exportRowsCsv(
        'waitlist',
        ['Class', 'Position', 'Dog', 'Added'],
        groups.flatMap(({ cls, entries }) =>
          entries.map(entry => [
            cls.name,
            entry.position,
            entry.dog?.call_name ?? entry.dog?.name ?? '',
            entry.created_at ?? '',
          ])
        )
      ),
  });

  // Verify secretary role access
  if (
    !hasRole(UserRole.SECRETARY) &&
    !hasRole(UserRole.CLUB_ADMIN) &&
    !hasRole(UserRole.SITE_ADMIN)
  ) {
    return <AccessRestrictedState />;
  }

  const closeDialog = () => {
    setActionDialog({ open: false, action: null, entry: null });
  };

  return (
    <div className="space-y-6">
      {waitListSettings?.entryMethod === 'random_draw' && <RunDrawPanel showId={showId} />}

      {/* MYK9-3185: the settings form lives once, on the show's Edit panel (Waitlist & draw tab);
          this tab links there instead of repeating it. */}
      <div
        className="rounded-lg border bg-card px-4 py-3 text-sm"
        data-testid="waitlist-settings-link"
      >
        <Link
          to={getShowWaitlistSettingsHref(showId)}
          className="inline-flex min-h-[44px] items-center font-medium text-primary underline"
        >
          Waitlist settings: how entries are accepted, automatic offers, judge-day capacity, offer
          window, mail-in hold
        </Link>
        <p className="text-muted-foreground">
          These settings are in Edit show, under Waitlist &amp; draw.
        </p>
      </div>

      {error && (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription className="flex items-center justify-between gap-2">
            {error}
            <Button variant="outline" onClick={retry}>
              Try again
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {/* A failed capacity read is its own state, never "no judge-days" or "0 spots". It shares
          the page's one recovery path with the queue errors. */}
      {capacityError && !isCapacityUnavailable && (
        <Alert variant="destructive" data-testid="judge-day-capacity-error">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription className="flex items-center justify-between gap-2">
            Judge-day capacity could not be loaded.
            <Button variant="outline" onClick={retry}>
              Try again
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {isCapacityUnavailable && judgeDays.length === 0 && (
        <p className="text-sm text-muted-foreground" data-testid="judge-day-capacity-offline">
          Judge-day capacity needs a connection, so the cards are unavailable offline. The waitlists
          below are read from this device.
        </p>
      )}

      {/* Offline with figures on screen. isCapacityUnavailable alone misses a page that loaded
          online and went offline while idle: nothing refetches, so the query never parks. */}
      {(isCapacityUnavailable || isOffline) && judgeDays.length > 0 && (
        <p className="text-sm text-muted-foreground" data-testid="judge-day-capacity-stale">
          Offline: these capacity figures are from the last time this page was online and may be out
          of date.
        </p>
      )}

      {/* The "Entry limits" scroll lands on this block, so the show-wide line is inside it
          once there are cards; with none, the line stands alone. */}
      {judgeDays.length > 0 ? (
        <div id={JUDGE_LIMITS_ELEMENT_ID} className="scroll-mt-20 space-y-6">
          <ShowEntryLimitLine showId={showId} />
          <JudgeCapacityOverview
            judgeDays={judgeDays}
            onViewWaitList={(judgeId, showDate) => {
              viewJudgeDay(judgeId, showDate);
              setViewRequests(n => n + 1);
            }}
            capacityShowId={showId}
          />
        </div>
      ) : (
        <ShowEntryLimitLine showId={showId} />
      )}

      {selectedJudgeDay && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3
              ref={selectedHeadingRef}
              tabIndex={-1}
              className="scroll-mt-20 text-lg font-semibold outline-none"
              data-testid="waitlist-selected-heading"
            >
              Waitlist for {selectedJudgeDay.judgeName},{' '}
              {formatWeekdayMonthDay(selectedJudgeDay.showDate)}
            </h3>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={returnToCard}>
                Back to this day's card
              </Button>
              <Button variant="outline" onClick={showAllClasses}>
                Show every class
              </Button>
            </div>
          </div>
          <JudgeDayStatsCards
            judgeDay={selectedJudgeDay}
            waitlistState={waitlistState}
            timeZone={entryZone.timeZone}
            entryWindow={
              // Unread (settings, or the show's trials and so its zone) claims nothing.
              waitListSettings && entryZone.isReady
                ? {
                    entryOpenDate: waitListSettings.drawPeriod.entryOpenDate,
                    entryOpenTime: waitListSettings.drawPeriod.entryOpenTime,
                    entryCloseDate: waitListSettings.config.entryCloseDate,
                    entryCloseTime: waitListSettings.config.entryCloseTime,
                  }
                : undefined
            }
            mailInRelease={
              waitListSettings
                ? {
                    autoRelease: waitListSettings.config.mailInAutoRelease,
                    releaseDate: waitListSettings.config.mailInReleaseDate,
                  }
                : undefined
            }
          />
        </>
      )}

      <ListFilterBar
        searchValue={searchTerm}
        onSearchChange={setSearchTerm}
        searchPlaceholder="Search by dog..."
        fields={[]}
      />
      <ListResultLine
        ready={!isLoading && !error}
        shown={shownCount}
        total={waitlistEntries.length}
        noun={['dog', 'dogs']}
        filtered={searchTerm !== ''}
        onShowAll={() => setSearchTerm('')}
      />

      <RunOutOffersNotice offers={runOutOffers} />

      {offers.length > 0 && (
        <OfferedWaitlistTable
          showId={showId}
          offers={offers}
          onSetActionDialog={setActionDialog}
          offline={isOffline}
        />
      )}

      {groups.map(({ cls, entries }) => (
        <WaitlistTable
          key={cls.id}
          entries={entries}
          selectedClass={cls}
          isLoading={false}
          searchActive={searchTerm !== ''}
          drawRun={drawRun}
          onSetActionDialog={setActionDialog}
          offline={isOffline}
          spot={spotByClass.get(cls.id)}
          autoOffer={autoOffer}
          nextEntry={entryById.get(spotByClass.get(cls.id)?.nextInLine?.id ?? '') ?? null}
        />
      ))}

      {groups.length === 0 && (
        <Card>
          <CardContent className="py-12 text-center">
            <ListOrdered className="mx-auto mb-4 h-12 w-12 text-muted-foreground opacity-50" />
            <h3 className="mb-2 text-lg font-medium">
              {isLoading
                ? 'Loading waitlists...'
                : searchTerm
                  ? 'No dogs match your search'
                  : selectedJudgeDay
                    ? 'No dogs are waiting on this judge-day'
                    : 'No dogs are waiting in this show'}
            </h3>
          </CardContent>
        </Card>
      )}

      <WaitlistActionDialog
        actionDialog={actionDialog}
        isProcessing={isProcessing}
        offerWindow={offerWindow}
        trialLabel={dialogTrialLabel}
        onClose={closeDialog}
        onOfferSpot={handleOfferSpot}
        onRemove={handleRemoveFromWaitlist}
        onWithdraw={handleWithdrawOffer}
      />
    </div>
  );
};

export default WaitlistManagementPage;
