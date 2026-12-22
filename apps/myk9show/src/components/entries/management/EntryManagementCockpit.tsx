import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { EnrollmentLedgerControls } from '@/hooks/useEnrollmentLedgerActions';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import type { RegistrationNumberDoor } from './registrationNumberDoor';
import type { BirthDateDoor } from './formChecklist';
import { cn } from '@/lib/utils';
import { useElementWidth } from '@/hooks/useElementWidth';
import { useEmailStatus } from '@/hooks/useEmailStatus';
import { useJuniorDeclaredEntryIds } from '@/hooks/useJuniorDeclaredEntryIds';
import type { useEntryManagementCockpit } from '@/hooks/useEntryManagementCockpit';
import { useEntryDecisionLifecycleEmails } from '@/features/lifecycle-emails';
import { EntryRegistrationQueue } from './EntryRegistrationQueue';
import { HandlerClashLanding, clashOpenFormButtonId } from './HandlerClashLandingList';
import { buildHandlerClashLanding } from './handlerClashLanding';
import { describeEmptyEntryQueue } from './entryQueueEmptyState';
import { TableSkeleton } from '@/components/common/SkeletonLoaders';
import { getEntryRegistrationRowId } from './showRegistrationProjection';
import { EntryFocusedRegistration } from './EntryFocusedRegistration';
import { useRevealOpenedForm } from './useRevealOpenedForm';
import { cockpitGridClass } from './cockpitGridClass';
import { useListScrollReturn } from './useListScrollReturn';
import { WaitlistCountLink } from './WaitlistCountLink';
import { EntryManagementBulkBar } from './EntryManagementBulkBar';
import { useDecisionEmailedStatusChange } from './useDecisionEmailedStatusChange';
import {
  entryCockpitResponsiveReducer,
  initialEntryCockpitResponsiveState,
} from './entryManagementCockpitResponsive';
import {
  buildSelectedEntriesExportCsv,
  selectedEntriesExportFilename,
} from './entrySelectionExport';
import { downloadCsv } from '@/utils/downloadCsv';
import type {
  BulkActionResult,
  BulkStatusChangeOptions,
  EntryClass,
  EntryManagementEntry,
  StatusChangeOptions,
} from '@/types/entry-management-types';
import type { CheckInStatus } from '@myk9/core';
import type { EntryStatus } from '@/types/show-registration-types';
import { sendRegistrationConfirmationEmail } from '@/components/shows/RegistrationWorkflow/sendRegistrationConfirmationEmail';
import { ENTRY_ACTION_COPY } from '@/hooks/entryManagementErrorCopy';
import type { EntriesRefresh } from '@/components/entries/management/checkInDesk/entriesRefresh';

// INTENT: `cockpit.state.queues` (the Filter menu's Status values) is
// the single source of registration-status filtering on Entry Management. Do
// not add a second status control: contradictory status filters create an
// honest-looking zero-registration state. Show-day check-in is also
// intentionally absent here; the page links to the canonical Check-in desk
// instead of duplicating that concern in registration management.

interface EntryManagementCockpitProps {
  entries: EntryManagementEntry[];
  /** Built by the PAGE (`useEntryManagementCockpit`) and passed down, so the
   * page's Filter menu and this list read one shared state
   * instead of each computing their own (MYK9-795). */
  cockpit: ReturnType<typeof useEntryManagementCockpit>;
  /** `registrationGroups` (unfiltered) is empty — the show itself has no
   * registrations, not just none matching the current queue/filters. */
  showHasNoRegistrations: boolean;
  /** A trial is selected but which classes it holds is still being read. */
  trialScopePending: boolean;
  /** A trial is selected but its class list could not be read, so trial
   * scoping cannot be applied and the counts are for the whole show. */
  trialClassesUnknown?: boolean;
  onRetryTrialClasses?: () => void;
  showId: string;
  /** Everyone on the show's waitlists (MYK9-3186); unset while unread. */
  waitlistCount?: number | undefined;
  showName?: string;
  busy?: boolean;
  lastEmailedMap?: Record<string, string>;
  onStatusChange: (
    entryId: string,
    status: EntryStatus,
    withdrawalReason?: string,
    options?: StatusChangeOptions
  ) => boolean | void | Promise<boolean | void>;
  /** This show's decisions are emailed with no preview (`showSendsDecisionEmailsUnasked`). */
  sendDecisionEmailsUnasked?: boolean;
  onCheckInStatusChange: (
    entry: EntryManagementEntry,
    entryClass: EntryClass,
    status: CheckInStatus
  ) => void;
  onOpenEditEntry?: (entry: EntryManagementEntry) => void;
  /** Where the entry form checklist's "Add number" goes for a held entry (MYK9-2591). */
  registrationNumberDoor?: (entry: EntryManagementEntry) => RegistrationNumberDoor;
  /** Where the entry form checklist's "no date of birth" warning opens the dog's edit (MYK9-2648). */
  birthDateDoor?: BirthDateDoor;
  onOpenArmbandDialog: (entry: EntryManagementEntry) => void;
  onOpenCompDialog: (entry: EntryManagementEntry) => void;
  onUncompEntry: (entryId: string) => void;
  onEntryRemoved: (entryId: string) => void;
  onBulkStatusChange: (
    entryIds: string[],
    status: EntryStatus,
    onFullSuccess?: () => void,
    options?: BulkStatusChangeOptions
  ) => BulkActionResult | Promise<BulkActionResult>;
  onSendDecisionEmail: (
    registrationId: string,
    message?: string,
    amountDue?: number
  ) => Promise<void>;
  onRefresh: () => void | Promise<void>;
  /** The re-read after a desk write; handed what the write stored so the list takes it at once. */
  onRefreshEntries?: EntriesRefresh | undefined;
  paymentLedger: EnrollmentLedgerControls;
}

export function EntryManagementCockpit({
  entries,
  cockpit,
  showHasNoRegistrations,
  trialScopePending,
  trialClassesUnknown = false,
  onRetryTrialClasses,
  showId,
  waitlistCount,
  showName,
  busy = false,
  lastEmailedMap = {},
  onStatusChange,
  sendDecisionEmailsUnasked = false,
  onCheckInStatusChange,
  onOpenEditEntry,
  registrationNumberDoor,
  birthDateDoor,
  onOpenArmbandDialog,
  onOpenCompDialog,
  onUncompEntry,
  onEntryRemoved,
  onBulkStatusChange,
  onSendDecisionEmail,
  onRefresh,
  onRefreshEntries,
  paymentLedger,
}: EntryManagementCockpitProps) {
  const focusedKey = cockpit.focusedGroup?.groupKey ?? null;
  const { ref, width } = useElementWidth<HTMLDivElement>();
  const [responsive, dispatchResponsive] = useReducer(
    entryCockpitResponsiveReducer,
    initialEntryCockpitResponsiveState
  );
  const previousFocusKey = useRef(cockpit.state.registrationKey);

  useEffect(() => {
    if (width !== null) {
      dispatchResponsive({
        type: 'measure',
        contentWidth: width,
        hasFocusedDetail: cockpit.state.registrationKey !== null,
      });
    }
  }, [cockpit.state.registrationKey, width]);

  useEffect(() => {
    const currentFocusKey = cockpit.state.registrationKey;
    const focusChanged = currentFocusKey && currentFocusKey !== previousFocusKey.current;
    previousFocusKey.current = currentFocusKey;
    if (focusChanged) dispatchResponsive({ type: 'open-detail' });
  }, [cockpit.state.registrationKey]);

  const registrationIds = useMemo(
    () => [...new Set(entries.map(entry => entry.registrationId).filter(Boolean))],
    [entries]
  );
  const { data: emailStatusMap } = useEmailStatus(registrationIds);
  const { data: juniorDeclaredEntryIds } = useJuniorDeclaredEntryIds(showId);
  const lifecycleEmails = useEntryDecisionLifecycleEmails({
    showId,
    showName,
    entries,
    sendUnasked: sendDecisionEmailsUnasked,
  });
  const [resendCooldowns, setResendCooldowns] = useState<Record<string, number>>({});
  const isResendDisabled = (registrationId: string) =>
    (resendCooldowns[registrationId] ?? 0) > Date.now();

  const handleResendEmail = async (registrationId: string) => {
    setResendCooldowns(current => ({ ...current, [registrationId]: Date.now() + 60_000 }));
    try {
      const result = await sendRegistrationConfirmationEmail(registrationId);
      if (!result.ok) throw new Error(result.error);
      toast.success('Confirmation email resent');
    } catch {
      setResendCooldowns(current => {
        const next = { ...current };
        delete next[registrationId];
        return next;
      });
      toast.error(ENTRY_ACTION_COPY.resendEmailFailed);
    }
  };

  // Bulk resend (MYK9-795): dedupes to one send per registration, skips any
  // target `isResendDisabled` now reports (re-checked here, at dispatch —
  // `registrationIds` is already resolved fresh by the caller from the live
  // selection), and clears the selection afterward the same way the existing
  // Accept/Reject `runBulkAndClear` does, regardless of individual failures —
  // a partial send still moves the selection out from under a spent action,
  // and each attempt already reports its own toast.
  const handleBulkResendEmail = async (registrationIds: string[]) => {
    await Promise.allSettled(registrationIds.map(handleResendEmail));
    cockpit.selection.clearSelection();
  };

  const handleExportSelectedCSV = (selectedEntries: EntryManagementEntry[]) => {
    if (selectedEntries.length === 0) return;
    downloadCsv(selectedEntriesExportFilename(), buildSelectedEntriesExportCsv(selectedEntries));
  };

  const decisionEmailed = useDecisionEmailedStatusChange({
    entries,
    showName,
    lifecycleEmails,
    onStatusChange,
    onBulkStatusChange,
  });

  // A link that names dogs (the Finish list's handler line, MYK9-2704) lands on exactly those dogs.
  const namedDogs = cockpit.state.entryIds.length > 0 && !cockpit.state.search.trim();
  const clashLanding = useMemo(
    () =>
      namedDogs
        ? buildHandlerClashLanding(
            cockpit.groups.flatMap(group => group.entries),
            new Set(cockpit.state.entryIds)
          )
        : [],
    [namedDogs, cockpit.groups, cockpit.state.entryIds]
  );
  // The entry a launcher link names (MYK9-2941), marked while its form is the one open.
  const markedEntryInFocusedForm =
    cockpit.state.markedEntryId &&
    cockpit.focusedGroup?.entries.some(item => item.id === cockpit.state.markedEntryId)
      ? cockpit.state.markedEntryId
      : null;
  const groupKeyByEntryId = useMemo(
    () =>
      new Map(
        cockpit.effectiveGroups.flatMap(group =>
          group.entries.map(item => [item.id, group.groupKey] as const)
        )
      ),
    [cockpit.effectiveGroups]
  );

  const selectedEntries = cockpit.selection.selectedItems.flatMap(group => group.entries);
  const showQueue = !responsive.compact || !responsive.detailOpen;
  const showDetail = !responsive.compact || responsive.detailOpen;
  const listWasRestored = useListScrollReturn(showQueue);
  const { paneRef, requestReveal } = useRevealOpenedForm(focusedKey);

  // "Back to list" on a narrow screen returns focus to the row it came from, once the URL has
  // dropped the form and the list has re-rendered. A focus set in the next frame instead sometimes
  // landed on the row's action just before that re-render replaced it (about 1 in 6 in a browser).
  // Holds the DOM id to focus: a form's row, or (on the handler landing) the dog's own button.
  const returnFocusToRow = useRef<string | null>(null);
  const openedFromDog = useRef<string | null>(null);
  useEffect(() => {
    const targetId = returnFocusToRow.current;
    if (!targetId || !showQueue || cockpit.state.registrationKey !== null) return;
    returnFocusToRow.current = null;
    // A restored scroll spot (useListScrollReturn) must not move; without one, show the row.
    document.getElementById(targetId)?.focus({ preventScroll: listWasRestored() });
  });

  return (
    <div ref={ref} className="space-y-4">
      {cockpit.state.search && (
        <p role="status" className="text-sm text-muted-foreground">
          Search covers the whole show. Clear search to use the view, Trial and Class filters.
        </p>
      )}

      {/*
        Trial scope could not be applied.

        A trial is selected but its class list never loaded, so we do not know
        which registrations belong to it. The queue below is therefore the whole
        show, not the trial. Saying so is the only honest option: scoping to an
        empty class list would report zero registrations and zero queue counts
        as fact, and silently dropping the scope would let the secretary act on
        the wrong trial believing it was filtered.
      */}
      {trialClassesUnknown && !cockpit.state.search && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm"
        >
          <span className="text-foreground">
            We couldn&rsquo;t load the classes for the trials you picked, so the list below shows
            the whole show.{' '}
            {onRetryTrialClasses
              ? 'Press Try again to load them.'
              : 'Refresh the page to try again.'}
          </span>
          {onRetryTrialClasses && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="min-h-11"
              onClick={onRetryTrialClasses}
            >
              Try again
            </Button>
          )}
        </div>
      )}

      <div className={cockpitGridClass(responsive.compact)}>
        {/*
          Trial picked, classes not back yet. `trialScopePending` is true here,
          so the queue would render EVERY registration in the show while
          appearing scoped to the trial -- and "Select all on page" would then
          bulk-act on another trial's entries. Refusing to scope is the right
          call once the read has failed, but during the read the honest answer
          is "not yet", not a superset presented as a subset.
        */}
        {(showQueue || showDetail) && trialScopePending && (
          <div role="status" aria-label="Loading the picked trials' entry forms" className="py-4">
            <TableSkeleton rows={6} columns={4} />
          </div>
        )}

        {showQueue && !trialScopePending && (
          <div className="min-w-0 space-y-4">
            {/* MYK9-635: "All registrations 514" beside a show page saying 517 entries read as a
                bucket that excluded Needs review. It never was: the two numbers count registrations
                and entries, both from one pass over the groups the list is built from, so the page
                states the pair. Withheld under a scope or a search, where neither number would be
                true of the rows below -- see `useEntryManagementCockpit`. */}
            {/* MYK9-3276: the totals head the list's own column, not the whole page, so the open
                form beside it (or in place of it on a phone) starts a line higher. */}
            {cockpit.queueTotalsDescribeWholeShow && (
              <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                <p className="text-sm text-muted-foreground" data-testid="registration-totals">
                  {cockpit.queueTotals.registrationCount}
                  {'\u00a0'}
                  {cockpit.queueTotals.registrationCount === 1 ? 'form' : 'forms'} ·{' '}
                  {cockpit.queueTotals.entryCount}
                  {'\u00a0'}
                  {cockpit.queueTotals.entryCount === 1 ? 'entry' : 'entries'}
                </p>
                {/* A show-wide fact: shown only where the totals line is (nothing narrows the
                    list), so it can never read as the count for what is on screen. */}
                <WaitlistCountLink showId={showId} count={waitlistCount} />
              </div>
            )}
            {namedDogs ? (
              <HandlerClashLanding
                classes={clashLanding}
                groupKeyByEntryId={groupKeyByEntryId}
                focusedKey={focusedKey}
                onOpenForm={(groupKey, entryId) => {
                  openedFromDog.current = entryId;
                  cockpit.setFocus(groupKey);
                  requestReveal(groupKey);
                }}
                onOpenEditEntry={onOpenEditEntry}
              />
            ) : (
              <EntryRegistrationQueue
                groups={cockpit.page.items}
                focusedKey={focusedKey}
                selectedKeys={cockpit.selection.selectedIds}
                allSelected={cockpit.selection.isAllSelected}
                partiallySelected={cockpit.selection.isPartiallySelected}
                onFocus={group => {
                  returnFocusToRow.current = null;
                  cockpit.setFocus(group.groupKey);
                  dispatchResponsive({ type: 'open-detail' });
                  requestReveal(group.groupKey);
                }}
                onToggle={cockpit.selection.toggleItem}
                onToggleAll={cockpit.selection.toggleAll}
                rangeStart={cockpit.page.rangeStart}
                rangeEnd={cockpit.page.rangeEnd}
                total={cockpit.page.total}
                showHasNoRegistrations={showHasNoRegistrations}
                emptyCopy={describeEmptyEntryQueue(
                  cockpit.state,
                  cockpit.queueTotals.registrationCount,
                  cockpit.queueCounts.all
                )}
                pageIndex={cockpit.page.pageIndex}
                pageCount={cockpit.page.pageCount}
                onPageChange={cockpit.setPageIndex}
              />
            )}
          </div>
        )}

        {showDetail && !trialScopePending && cockpit.focusedGroup && (
          <div
            ref={paneRef}
            className={cn(
              // Under the pinned show header (its measured `--show-header-h`) and the 3rem tab strip;
              // keep in step with `showStickyLayout`. Written out because Tailwind only sees literal class names.
              !responsive.compact &&
                'sticky top-[calc(var(--app-top-inset,3rem)+1rem)] lg:top-[calc(var(--app-top-inset,3rem)+var(--show-header-h,0px)+3rem+1rem)]'
            )}
          >
            <EntryFocusedRegistration
              key={cockpit.focusedGroup.groupKey}
              registration={cockpit.focusedGroup}
              focusHeadingOnMount={responsive.compact}
              {...(responsive.compact
                ? {
                    onBack: () => {
                      returnFocusToRow.current =
                        namedDogs && openedFromDog.current
                          ? clashOpenFormButtonId(openedFromDog.current)
                          : focusedKey
                            ? getEntryRegistrationRowId(focusedKey)
                            : null;
                      dispatchResponsive({ type: 'close-detail' as const });
                      cockpit.setFocus(null);
                    },
                  }
                : {})}
              onStatusChange={decisionEmailed.onStatusChange}
              onEntryRefunded={onRefresh}
              onEntryRestored={onRefresh}
              onRefreshEntries={onRefreshEntries ?? onRefresh}
              onCheckInStatusChange={onCheckInStatusChange}
              onOpenEditEntry={onOpenEditEntry}
              registrationNumberDoor={registrationNumberDoor}
              birthDateDoor={birthDateDoor}
              onOpenArmbandDialog={onOpenArmbandDialog}
              onCompEntry={entryId => {
                const entry = cockpit.focusedGroup?.entries.find(item => item.id === entryId);
                if (entry) onOpenCompDialog(entry);
              }}
              onUncompEntry={onUncompEntry}
              onEntryRemoved={onEntryRemoved}
              showCheckInStatus={false}
              matchingEntryIds={
                new Set([
                  ...(cockpit.matchingEntryIdsByGroup.get(cockpit.focusedGroup.groupKey) ?? []),
                  ...(markedEntryInFocusedForm ? [markedEntryInFocusedForm] : []),
                ])
              }
              {...(cockpit.state.entryIds.length > 0 && !cockpit.state.search.trim()
                ? { matchLabel: 'Same handler' }
                : markedEntryInFocusedForm
                  ? { matchLabel: 'Chosen class' }
                  : {})}
              onBulkStatusChange={decisionEmailed.onBulkStatusChange}
              paymentLedger={paymentLedger}
              emailStatusMap={emailStatusMap}
              juniorDeclaredEntryIds={juniorDeclaredEntryIds}
              onResendEmail={handleResendEmail}
              isResendDisabled={isResendDisabled}
              onSendDecisionEmail={onSendDecisionEmail}
              lastDecisionEmailedAt={
                cockpit.focusedGroup.enrollmentId
                  ? lastEmailedMap[cockpit.focusedGroup.enrollmentId]
                  : undefined
              }
              lifecycleDecisionEmailStatusMap={lifecycleEmails.statusMap}
              onReviewLifecycleEmail={lifecycleEmails.reviewReadyEmail}
              onPrepareCorrectionEmail={lifecycleEmails.prepareCorrectionEmail}
            />
          </div>
        )}
      </div>

      <EntryManagementBulkBar
        registrations={cockpit.selection.selectedCount}
        selectedEntries={selectedEntries}
        onBulkStatusChange={decisionEmailed.onBulkStatusChange}
        onClear={cockpit.selection.clearSelection}
        busy={busy}
        isResendDisabled={isResendDisabled}
        onBulkResend={handleBulkResendEmail}
        onExportSelected={handleExportSelectedCSV}
      />
      {lifecycleEmails.dialog}
    </div>
  );
}
