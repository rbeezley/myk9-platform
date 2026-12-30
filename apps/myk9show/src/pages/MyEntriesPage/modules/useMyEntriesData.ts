/**
 * Data hook for MyEntriesPage
 * Handles fetching, transformation, and real-time updates
 * @module MyEntriesPage/hooks
 */

import type { ExpectedCheckIn } from '@/services/show-day/checkInStatus';
import { useState, useEffect, useCallback, useRef } from 'react';
import { CLASS_NOT_PUBLISHED_LABEL, CLASS_DETAILS_UNAVAILABLE_LABEL } from './myShowsCopy';
import { useAuthContext } from '@/hooks/useAuthContext';
import { useEntriesPersonId } from '@/hooks/useEntriesPersonId';
import type { PersonIdentityState } from '@/context/authContextTypes';
import {
  deriveAccountEntryReadState,
  type AccountEntryReadState,
} from '@/features/account-entry-read/accountEntryReadState';
import { deriveEntriesIdentityState, type EntriesIdentityState } from './entriesIdentityState';
import {
  useRereadOnIdentityConfirmation,
  type EntriesReadOutcome,
} from './useRereadOnIdentityConfirmation';
import { auditService } from '@/services/AuditService';
import { AuditAction } from '@/types/audit-types';
import { CheckInStatus } from '@/types/check-in-types';
import { EntryStatus, PaymentStatus } from '@/types/show-registration-types';
import { logger } from '@/services/LoggingService';
import { getUserEntries, type UserEntriesSource } from '@/services/database/entries';
import { saveEnteredShowsOffline } from '@/features/account-entry-read/saveEnteredShowsOffline';
import {
  mapEntryStatus,
  mapPaymentStatus,
  mapClassEntryStatus,
} from '@/utils/entryManagementUtils';
import { resolveEffectivePaymentStatus } from '@/utils/effectivePaymentStatus';
import {
  mapEntryRowToBalanceSource,
  summarizeEntryBalancesFromSource,
  UNKNOWN_ENTRY_BALANCE_SUMMARY,
  type EntryBalanceRawRow,
  type EntryBalanceSummary,
} from '@/features/payments/entryBalanceSummary';
import { formDueByEntryId, type FormDueShare } from '@/features/payments/formDue';
import { isShowClosedOut } from '@/features/show-workbench/showCloseOutShow';
import { resolveTrialTimezone, type EntryRowTrial } from './entryRowTrial';
import { getEntryWindowTimezone } from '@/utils/entryWindowDate';
import { parseShowDate } from './myEntriesStats.helpers';
import { normalizeCheckInStatus } from './myEntriesUtils';
import { groupEntriesByOrder } from './groupEntriesByOrder';
import { shouldRenderOwnEntry } from './ownEntryVisibility';
import type { MyEntry, EntryClass } from './my-entries-types';
import { SHOW_NOT_PUBLISHED_LABEL } from '@/lib/showNotPublished';
import {
  getEntryStatusKindForDisplay,
  isOpenWaitlistOfferEntry,
  type EntryStatusKind,
} from '@/services/entryDisplay/entryDisplaySelectors';
import { getClassReEntryBlock } from '@/services/entryDisplay/classReEntry';

interface UseMyEntriesDataReturn {
  entries: MyEntry[];
  /**
   * Amount-due summary computed from the same RAW, ungrouped per-class rows
   * (via `mapEntryRowToBalanceSource` + `summarizeEntryBalances`) that My
   * Payments uses — not from the grouped `entries` cards above. Grouping
   * cards by order/dog (see `groupEntriesByOrder`) is lossy for money math:
   * it only keeps the first row's `payment_status` per order, so a
   * registration-less order whose class rows have different payment
   * statuses would otherwise show a different amount due here than on My
   * Payments. See `exhibitor-money-clarity` spec + `crossSurfaceAmountDue.test.ts`.
   */
  balanceSummary: EntryBalanceSummary;
  /**
   * Where the rows came from. The page passes it to `MyShowsList`, which is the
   * only way any money on My Shows is derived; nothing else may branch on it
   * for money (MYK9-629 restructure 1-2).
   */
  source: UserEntriesSource;
  /**
   * Whether we know which person these entries belong to. `unresolved` is a
   * real state, distinct from "no entries": the `people` lookup pauses
   * offline, so an empty list under an unresolved identity proves nothing.
   */
  identityState: EntriesIdentityState;
  readState: AccountEntryReadState;
  isLoading: boolean;
  isError: boolean;
  refreshing: boolean;
  /** Counts the server's answers, so a caller can tell a later read from an earlier one. */
  confirmedReads: number;
  /**
   * When the server answered with the rows on screen; null when they came from the replica or
   * belong to no confirmed read for this account. A stale gate call names this time, never the
   * replication pass time, which advances when downloads fail or only other tables sync.
   */
  lastConfirmedAt: Date | null;
  refreshEntries: () => Promise<void>;
  updateEntryCheckIn: (
    entryId: string,
    classId: string,
    status: CheckInStatus,
    notes?: string,
    expected?: ExpectedCheckIn
  ) => Promise<number | undefined>;
}

/**
 * Stable identity-fence value. Callers use `entries` in memo and effect
 * dependencies, so an unloaded identity must not create a new empty array on
 * every render while its account read is pending.
 */
const EMPTY_MY_ENTRIES: MyEntry[] = [];

export interface PersistCheckInStatusInput {
  entryId: string;
  classId: string;
  newStatus: CheckInStatus;
  /** Set by a Pull Undo: the server refuses the write if the entry no longer matches (MYK9-1911). */
  expected?: ExpectedCheckIn;
}

interface UseMyEntriesDataOptions {
  /** Resolves to the entry version the write produced, when the writer reports one. */
  persistCheckInStatus: (input: PersistCheckInStatusInput) => Promise<number | undefined | void>;
}

type OwnEntryResultRow = Record<string, unknown> & {
  class_results_released_at?: string | null;
  dog_image_url?: string | null;
  deleted_at?: string | null;
  refund_amount?: number | null;
  refunded_at?: string | null;
  /** Not a column: the row's share of a part-paid form's balance (MYK9-3760). */
  form_due?: FormDueShare | undefined;
  /** Present on BOTH read paths (USER_ENTRIES_SELECT and the replication mapper). */
  show_id?: string | null;
};

function getOwnEntryStatusKind(
  rawStatus: string | null | undefined,
  rawCheckInStatus: string | null | undefined,
  isShowCancelled: boolean
): EntryStatusKind {
  return isShowCancelled ? 'withdrawn' : getEntryStatusKindForDisplay(rawStatus, rawCheckInStatus);
}

function getOwnEntryPaymentStatus(
  entry: OwnEntryResultRow,
  registrationPaymentStatus: string | null | undefined,
  isShowCancelled: boolean
) {
  // The card badge reads from the same rule as the balance: an order's `paid`
  // may not mask an entry that is still `pending` (MYK9-495), or the card says
  // "Paid" over live debt. A cancelled show still reads the entry row alone —
  // the refund reconciliation below owns that case.
  const rowStatus = entry.payment_status as string | null | undefined;
  const status = isShowCancelled
    ? mapPaymentStatus(rowStatus as string)
    : (resolveEffectivePaymentStatus(
        rowStatus != null ? mapPaymentStatus(rowStatus) : null,
        registrationPaymentStatus != null ? mapPaymentStatus(registrationPaymentStatus) : null,
        entry.card_paid === true
      ) ?? PaymentStatus.PENDING);
  const refundAmount = Number(entry.refund_amount ?? 0);
  const entryFee = Number(entry.entry_fee ?? 0);
  if (
    isShowCancelled &&
    refundAmount > 0 &&
    status !== PaymentStatus.REFUNDED &&
    status !== PaymentStatus.PARTIAL_REFUND
  ) {
    return refundAmount >= entryFee ? PaymentStatus.REFUNDED : PaymentStatus.PARTIAL_REFUND;
  }
  return status;
}

/**
 * Hook for managing user entries data
 * Handles loading, real-time updates, and check-in status changes
 */
export function useMyEntriesData({
  persistCheckInStatus,
}: UseMyEntriesDataOptions): UseMyEntriesDataReturn {
  const { user, loading: authLoading, personIdentityState } = useAuthContext();
  // The one resolver, shared with My Payments and both ringside hooks, so the
  // `getUserEntries` cache is one key per account (MYK9-629 restructure 4).
  const personId = useEntriesPersonId();
  // Whether we know WHO these entries belong to. The page gates its first-run
  // claim on this: `entries: []` from an unresolved identity is an absence of
  // knowledge, not an absence of entries (see entriesIdentityState).
  const identityState = deriveEntriesIdentityState({
    authLoading,
    hasUser: Boolean(user?.id),
    personId,
    personIdentityState,
  });
  const entryPersonIdentityState: PersonIdentityState =
    personIdentityState ?? (personId ? 'resolved' : 'unresolved');
  const [entries, setEntries] = useState<MyEntry[]>([]);
  // Before the first read lands, the balance is UNKNOWN, not zero: a zeroed
  // `known` summary is the "$0.00, paid up" claim this page is not entitled to
  // make about an account it has not read yet.
  const [balanceSummary, setBalanceSummary] = useState<EntryBalanceSummary>(
    UNKNOWN_ENTRY_BALANCE_SUMMARY
  );
  const [source, setSource] = useState<UserEntriesSource>('replica-after-error');
  const [isLoading, setIsLoading] = useState(true);
  const [isError, setIsError] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [confirmedReads, setConfirmedReads] = useState(0);
  const [lastConfirmedAt, setLastConfirmedAt] = useState<Date | null>(null);
  const currentIdentity =
    user?.id && user.is_anonymous !== true && personId ? `${user.id}::${personId}` : null;
  /** Incremented synchronously when the account identity changes. */
  const requestGenerationRef = useRef(0);
  const currentIdentityRef = useRef<string | null>(currentIdentity);
  /** Identity that the loading/error state belongs to. */
  const stateIdentityRef = useRef<string | null>(currentIdentity);
  /** The `user.id::personId` the rows in `entries` were loaded for. */
  const loadedIdentityRef = useRef<string | null>(null);
  /** Incremented per read; only the latest read may write state (MYK9-738). */
  const readSeqRef = useRef(0);
  /** Set below once the re-read hook exists; loadMyEntries is declared first. */
  const recordOutcomeRef = useRef<(outcome: EntriesReadOutcome) => void>(() => {});
  const recordStartRef = useRef<() => void>(() => {});

  // Suppress prior-account rows in the render that observes a new identity;
  // the effect below then starts the new read. The generation fences every
  // late continuation from the prior request, including its `finally` block.
  if (currentIdentityRef.current !== currentIdentity) {
    currentIdentityRef.current = currentIdentity;
    requestGenerationRef.current += 1;
    stateIdentityRef.current = null;
    loadedIdentityRef.current = null;
  }

  /**
   * Transforms database entry to MyEntry format
   */
  const transformEntry = useCallback((entry: OwnEntryResultRow): MyEntry => {
    // Type assertions for nested objects
    const dog = entry.dog as {
      id: string;
      name: string;
      call_name?: string;
      owner_id?: string | null;
      co_owner_id?: string | null;
    } | null;
    const show = entry.show as {
      id: string;
      name: string;
      start_date: string;
      end_date?: string | null;
      deleted_at?: string | null;
      status?: string | null;
      entry_close_date?: string | null;
      entry_close_time?: string | null;
      trials?: { id?: string | null; date?: string | null; timezone?: string | null }[] | null;
      allow_class_changes_after_close?: boolean | null;
      allow_same_day_move_ups?: boolean | null;
      venue_name?: string;
      location?: string | null;
      city?: string;
      state?: string;
    } | null;
    // Each entry row from getUserEntries represents one dog in one class.
    // The class data is available via the `class` join (class:class_id).
    const classData = entry.class as {
      id: string;
      name: string;
      class_number?: string;
      start_time?: string | null;
      ring?: string | null;
      /** Server-kept count of dogs scored in the class: the "of N" of a placement (MYK9-2138). */
      scored_count?: number | null;
      judge_signed_off_at?: string | null;
      trial?: EntryRowTrial | null;
    } | null;
    // Discipline gates the jump-height field. Prefer entries.trial_id, but fall
    // back through class.trial_id so legacy entries with NULL trial_id still work.
    const trialData = entry.trial as EntryRowTrial | null;
    const armband = entry.armband ? String(entry.armband) : undefined;
    // Per-ROW payment facts, carried onto the class row so the grouped card can
    // reconcile money across rows instead of inheriting the first row's status
    // (exhibitor-money-clarity). Mirrors mapEntryRowToBalanceSource's
    // registration-overrides-row precedence.
    const rowRegistration = entry.registration as {
      id?: string;
      confirmation_number?: string;
      payment_status?: string | null;
    } | null;
    const rowPaymentMethod = (entry.payment_method as string | null) ?? null;
    const trialDate = parseShowDate(trialData?.date ?? classData?.trial?.date);
    const trialNumber = trialData?.trial_number ?? classData?.trial?.trial_number ?? undefined;
    const trialName = trialData?.name ?? classData?.trial?.name ?? undefined;
    const trialTimezone = resolveTrialTimezone(trialData, classData?.trial);
    const rawEntryStatus = entry.entry_status as string | null | undefined;
    const isShowCancelled = Boolean(show?.deleted_at);
    const rowPaymentStatus = getOwnEntryPaymentStatus(
      entry,
      rowRegistration?.payment_status,
      isShowCancelled
    );
    // Ground truth for the paid strip (MYK9-804): this row's OWN
    // `entries.payment_status`, never folded against the registration's. See
    // `EntryClass.rawPaymentStatus`.
    const rawEntryPaymentStatus = entry.payment_status
      ? mapPaymentStatus(entry.payment_status as string)
      : undefined;
    const entryStatusKind = getOwnEntryStatusKind(
      rawEntryStatus,
      entry.check_in_status as string | null | undefined,
      isShowCancelled
    );

    // Build a single-element classes array from this entry row's own data.
    // The `class:class_id` join can be unresolved during the partial-
    // replication window (the entry row synced before its class relation),
    // but the row's own fee/status/payment fields are still real — dropping
    // the row here (an empty `classes` array) is what let a mixed order's
    // balance undercount the raw-row `balanceSummary` used elsewhere on this
    // page. Emit the row with placeholder class-identity fields instead so
    // its money still flows into `groupEntriesByOrder` / `buildOrderBalance`.
    const classes: EntryClass[] = [
      {
        id: entry.id as string,
        movedFromEntryId: (entry.moved_from_entry_id as string | null) ?? null,
        deletedAt: (entry.deleted_at as string | null) ?? null,
        refundAmount: entry.refund_amount == null ? null : Number(entry.refund_amount),
        ...(entry.refunded_at ? { refundedAt: new Date(entry.refunded_at) } : {}),
        entryStatus: mapEntryStatus(entry.entry_status as string),
        entryStatusKind,
        isOpenWaitlistOffer: isOpenWaitlistOfferEntry(rawEntryStatus),
        isLapsedOffer: getClassReEntryBlock(rawEntryStatus) === 'lapsed',
        classId: classData?.id,
        // Money flows through even when the class join hasn't replicated yet,
        // but class-scoped actions (check-in) must not — see EntryClass.unresolved.
        unresolved: !classData,
        name:
          classData?.name || (show ? CLASS_DETAILS_UNAVAILABLE_LABEL : CLASS_NOT_PUBLISHED_LABEL),
        number: classData?.class_number || '',
        fee: (entry.entry_fee as number) || 0,
        trialDate,
        startTime: classData?.start_time || undefined,
        ring: classData?.ring?.trim() || undefined,
        trialName,
        trialNumber,
        trialTimezone,
        jumpHeight: (entry.jump_height as string) || undefined,
        trialType: trialData?.trial_type || classData?.trial?.trial_type || undefined,
        runOrder: (entry.run_order as number) || undefined,
        status: mapClassEntryStatus(entry.entry_status as string),
        // MYK9-632: WHICH withdrawal, for the Edit Entry sheet's badge.
        withdrawalReasonCode: (entry.withdrawal_reason_code as string | null) ?? undefined,
        handler: (entry.handler as string) || undefined,
        handlerId: entry.handler_id as string | null | undefined,
        dogOwnerId: dog?.owner_id,
        dogCoOwnerId: dog?.co_owner_id,
        paymentStatus: rowPaymentStatus,
        rawPaymentStatus: rawEntryPaymentStatus,
        paymentMethod: rowPaymentMethod,
        formDue: entry.form_due,
        // Read the persisted check-in status instead of hardcoding undefined,
        // or the card always shows "Not Checked In" even after a check-in.
        checkInStatus: normalizeCheckInStatus(entry.check_in_status),
        isScored: (entry.is_scored as boolean) || false,
        resultStatus: (entry.result_status as EntryClass['resultStatus']) ?? undefined,
        searchTimeSeconds: (entry.search_time_seconds as number) ?? undefined,
        totalFaults: (entry.total_faults as number) ?? undefined,
        finalPlacement: (entry.final_placement as number) ?? undefined,
        resultsReleasedAt: (entry.class_results_released_at as string | null) ?? undefined,
        classScoredCount: classData?.scored_count ?? undefined,
        judgeSignedOffAt: classData?.judge_signed_off_at ?? null,
        dogImageUrl: (entry.dog_image_url as string | null) ?? undefined,
        specialRequests: (entry.special_requests as string | null) ?? undefined,
      },
    ];

    const entryStatus = isShowCancelled
      ? EntryStatus.CANCELLED
      : mapEntryStatus(entry.entry_status as string);
    // MYK9-631 AC4: the real confirmation number, or none. The old
    // `entry.id.slice(0, 8).toUpperCase()` fallback minted an id fragment HERE,
    // before any component saw the row, so deleting it in one component left
    // three producers behind. A legacy entry with no online registration has no
    // confirmation number, and the surfaces below now say nothing rather than
    // inventing one.
    const confirmationNumber = rowRegistration?.confirmation_number ?? undefined;

    return {
      id: entry.id as string,
      // Preserve genuine nullness (secretary/mail-in entries have no online
      // registration) — groupEntriesByOrder falls back to a show+dog key for
      // these instead of merging them under a synthetic per-row id.
      registrationId: (entry.registration_id as string | null) ?? null,
      // The show RELATION can be unresolved during the partial-replication
      // window while the row's own `show_id` is already present — prefer it, or
      // every show-scoped action (payment cart, show link) loses its target.
      showId: show?.id || entry.show_id || '',
      // MYK9-1147: a show the exhibitor cannot read (draft) has no name and no
      // date to show. Say so plainly rather than inventing either.
      showName: show ? show.name || SHOW_NOT_PUBLISHED_LABEL : SHOW_NOT_PUBLISHED_LABEL,
      isShowUnreadable: !show,
      isShowHidden: show?.status === 'draft',
      isShowCancelled,
      // MYK9-778: closeout ends the show for "Pull or withdraw", as the server's
      // withdraw_own_entry does. Both read paths carry shows.status.
      isShowClosedOut: isShowClosedOut(show?.status),
      // Date-only DB columns ("YYYY-MM-DD") must be read as local days, not UTC,
      // or a show ending today is misread as yesterday (see parseShowDate).
      showDate: parseShowDate(show?.start_date),
      showEndDate: parseShowDate(show?.end_date),
      location: {
        venue: show?.venue_name || '',
        street: show?.location?.trim() || '',
        city: show?.city || '',
        state: show?.state || '',
      },
      dogName: dog?.call_name || dog?.name || 'Unknown Dog',
      dogId: dog?.id || '',
      armband,
      classes,
      // Rebuilt by groupEntriesByOrder from the top-level dog fields above —
      // this raw per-class-row shape never renders directly.
      dogs: [],
      totalFee: (entry.entry_fee as number) || 0,
      entryStatus,
      entryStatusKind,
      paymentStatus: rowPaymentStatus,
      paymentMethod: rowPaymentMethod,
      refundAmount: entry.refund_amount == null ? null : Number(entry.refund_amount),
      refundedAt: entry.refunded_at ? new Date(entry.refunded_at) : undefined,
      confirmationNumber,
      // A DATE column, not an instant: `new Date()` here read the midnight-UTC
      // round-trip as the previous evening (MYK9-384 / E28).
      entryCloseDate: parseShowDate(show?.entry_close_date),
      entryCloseTime: show?.entry_close_time ?? undefined,
      // The show's entry-window zone (its first trial's), as the server resolves it; the
      // order's own trials may all be later ones. Absent until the show's trials replicate.
      entryWindowTimezone: show?.trials?.length ? getEntryWindowTimezone(show.trials) : undefined,
      allowClassChangesAfterClose: show?.allow_class_changes_after_close ?? undefined,
      allowSameDayMoveUps: show?.allow_same_day_move_ups ?? undefined,
      submittedAt: new Date((entry.submitted_at as string) || (entry.created_at as string)),
      lastUpdated: new Date(entry.updated_at as string),
    };
  }, []);

  /**
   * Loads user entries from the database
   */
  const loadMyEntries = useCallback(async () => {
    // Which account the rows currently in state belong to. Preserving entries
    // across a failed reload is only correct for a RETRY BY THE SAME PERSON.
    // If the identity changed, the rows on screen are someone else's: without
    // this, a signed-in-as-B fetch that fails would leave A's dogs, shows and
    // balance rendered on B's page. Clearing happens BEFORE the fetch, so a
    // rejection cannot leave the previous exhibitor's data behind.
    const identity = currentIdentity;
    const requestGeneration = requestGenerationRef.current;
    const isCurrentIdentity = () => currentIdentityRef.current === identity;

    if (!isCurrentIdentity()) return;

    const readSeq = ++readSeqRef.current;
    // A later read (refresh, confirmation re-read) supersedes this one, so a
    // slow unconfirmed read can never overwrite a newer confirmed result.
    const isCurrentRequest = () =>
      requestGenerationRef.current === requestGeneration &&
      readSeqRef.current === readSeq &&
      isCurrentIdentity();

    if (identity !== loadedIdentityRef.current) {
      loadedIdentityRef.current = null;
      setEntries([]);
      setBalanceSummary(UNKNOWN_ENTRY_BALANCE_SUMMARY);
      setSource('replica-after-error');
      setLastConfirmedAt(null);
      setIsError(false);
      setRefreshing(false);
      stateIdentityRef.current = identity;
      setIsLoading(true);
    }

    // `user?.id` and `personId` are restated rather than inferred from
    // `identity`: TypeScript cannot narrow them through the template literal
    // above, and `getUserEntries` takes a non-null id.
    if (!identity || !user?.id || !personId) {
      setIsLoading(false);
      return;
    }

    recordStartRef.current();
    try {
      const { data, error, source: rowSource } = await getUserEntries(personId);

      if (!isCurrentRequest()) return;

      if (error) {
        logger.error('Failed to load entries:', 'pages', {}, error as Error);
        // INTENT: keep whatever we already loaded. The error surface tells the
        // exhibitor "Your saved information is still here" — clearing `entries`
        // here made that sentence false and emptied the page on a transient
        // reload failure, which is exactly the "poor connectivity feels like
        // user failure" state PRODUCT.md forbids. Only the flag changes.
        setIsError(true);
        recordOutcomeRef.current('error');
        return;
      }

      const allRows = data as OwnEntryResultRow[];
      const balanceSources = allRows.map(row =>
        mapEntryRowToBalanceSource(row as EntryBalanceRawRow)
      );
      const formDues = formDueByEntryId(balanceSources);
      const rawRows = allRows.filter(shouldRenderOwnEntry);
      const userEntries = groupEntriesByOrder(
        rawRows.map(entry =>
          transformEntry({ ...entry, form_due: formDues.get(entry.id as string) })
        )
      );
      setEntries(userEntries);
      setSource(rowSource);
      // Money math runs on the same raw, ungrouped rows My Payments uses —
      // see the `balanceSummary` doc comment above — and through the same one
      // gate, so an unconfirmed read yields `kind: 'unknown'` here exactly as
      // it does on My Payments.
      setBalanceSummary(summarizeEntryBalancesFromSource(balanceSources, rowSource));
      loadedIdentityRef.current = identity;
      setIsError(false);
      recordOutcomeRef.current(rowSource);
      // MYK9-601: only the server's own answer says which shows are worth
      // keeping; a replica read is already what the device has.
      const confirmed = rowSource.startsWith('confirmed');
      // The time belongs to the rows on screen: a replica read replacing them has no server time.
      setLastConfirmedAt(confirmed ? new Date() : null);
      if (confirmed) {
        setConfirmedReads(count => count + 1);
        saveEnteredShowsOffline(allRows);
      }
    } catch (error) {
      if (!isCurrentRequest()) return;
      logger.error('Failed to load entries:', 'pages', {}, error as Error);
      // Same contract as the `error` branch above: preserve the last good read.
      // Zeroing `balanceSummary` was the worse half — a $0 amount due is a
      // positive claim about what the exhibitor owes, not an absence of data.
      setIsError(true);
      recordOutcomeRef.current('error');
    } finally {
      if (isCurrentRequest()) setIsLoading(false);
    }
  }, [currentIdentity, personId, transformEntry, user?.id]);

  // Initial load
  useEffect(() => {
    loadMyEntries();
    auditService.log({
      action: AuditAction.READ,
      entityType: 'my_entries',
      entityId: user?.id || 'unknown',
      metadata: {
        page: 'my_entries',
        loadTime: new Date().toISOString(),
      },
    });
  }, [loadMyEntries, user?.id]);

  const { recordStart, recordOutcome } = useRereadOnIdentityConfirmation({
    identityKey: currentIdentity,
    identityConfirmed: entryPersonIdentityState === 'resolved',
    reload: loadMyEntries,
  });
  useEffect(() => {
    recordStartRef.current = recordStart;
    recordOutcomeRef.current = recordOutcome;
  }, [recordStart, recordOutcome]);

  /**
   * Refreshes entries data
   */
  const refreshEntries = useCallback(async () => {
    const refreshIdentity = currentIdentity;
    const refreshGeneration = requestGenerationRef.current;
    const isCurrentRefresh = () =>
      currentIdentityRef.current === refreshIdentity &&
      requestGenerationRef.current === refreshGeneration;
    if (!isCurrentRefresh()) return;

    setRefreshing(true);
    try {
      await loadMyEntries();
    } finally {
      // `loadMyEntries` swallows its own failures, but a future edit that lets
      // one escape would otherwise leave the retry button spinning and disabled
      // beside the error card — the one state the exhibitor needs it working in
      // (PR #2301 P3).
      if (isCurrentRefresh()) setRefreshing(false);
    }
  }, [currentIdentity, loadMyEntries]);

  const hasCurrentEntries =
    currentIdentity !== null && loadedIdentityRef.current === currentIdentity;
  const visibleEntries = hasCurrentEntries ? entries : EMPTY_MY_ENTRIES;
  const visibleBalanceSummary = hasCurrentEntries ? balanceSummary : UNKNOWN_ENTRY_BALANCE_SUMMARY;
  const visibleSource = hasCurrentEntries ? source : 'replica-after-error';
  const visibleLastConfirmedAt = hasCurrentEntries ? lastConfirmedAt : null;
  const visibleIsLoading =
    currentIdentity !== null && stateIdentityRef.current !== currentIdentity ? true : isLoading;
  const visibleIsError =
    currentIdentity !== null && stateIdentityRef.current === currentIdentity ? isError : false;
  const visibleRefreshing =
    currentIdentity !== null && stateIdentityRef.current === currentIdentity ? refreshing : false;

  /**
   * Updates check-in status for a class entry
   */
  const updateEntryCheckIn = useCallback(
    async (
      entryId: string,
      classId: string,
      status: CheckInStatus,
      notes?: string,
      expected?: ExpectedCheckIn
    ): Promise<number | undefined> => {
      // After grouping, entry.id is the first class row's id and may differ from
      // classId. Find the grouped card that contains the target class instead.
      const entry = visibleEntries.find(
        e => e.id === entryId || e.classes.some(c => c.id === classId)
      );
      const classEntry = entry?.classes.find(c => c.id === classId);

      if (!entry || !classEntry) return undefined;

      let persistedVersion: number | undefined;
      const previousStatus = classEntry.checkInStatus;
      const previousTime = classEntry.checkInTime;

      try {
        // Optimistic update
        setEntries(prev =>
          prev.map((e): MyEntry => {
            if (e.id === entryId) {
              return {
                ...e,
                classes: e.classes.map((c): EntryClass =>
                  c.id === classId ? { ...c, checkInStatus: status, checkInTime: new Date() } : c
                ),
                // Keep the per-dog nested classes (rendered in the dogs grid
                // for multi-dog orders) in lockstep with the flattened list.
                dogs: e.dogs.map(dog => ({
                  ...dog,
                  classes: dog.classes.map((c): EntryClass =>
                    c.id === classId ? { ...c, checkInStatus: status, checkInTime: new Date() } : c
                  ),
                })),
              };
            }
            return e;
          })
        );

        // classId is the individual entry row id — use it as the DB target so
        // grouped cards with multiple classes update the right row.
        const persisted = await persistCheckInStatus({
          entryId: classId,
          classId,
          newStatus: status,
          ...(expected && { expected }),
        });
        persistedVersion = typeof persisted === 'number' ? persisted : undefined;
      } catch (error) {
        logger.error('Failed to update check-in status:', 'pages', {}, error as Error);
        // Revert optimistic update
        setEntries(prev =>
          prev.map((e): MyEntry => {
            if (e.id === entryId) {
              return {
                ...e,
                classes: e.classes.map((c): EntryClass =>
                  c.id === classId
                    ? { ...c, checkInStatus: previousStatus, checkInTime: previousTime }
                    : c
                ),
                dogs: e.dogs.map(dog => ({
                  ...dog,
                  classes: dog.classes.map((c): EntryClass =>
                    c.id === classId
                      ? { ...c, checkInStatus: previousStatus, checkInTime: previousTime }
                      : c
                  ),
                })),
              };
            }
            return e;
          })
        );
        throw error;
      }

      // Bookkeeping, OUTSIDE the try. Inside it, a throw from the audit write
      // reverted a check-in the database had already accepted and re-threw, so
      // the exhibitor saw their check-in undone by a logging failure (PR #2301
      // P3). The persisted write above is the thing that must succeed.
      auditService.log({
        action: AuditAction.UPDATE,
        entityType: 'class_entry',
        entityId: classId,
        changes: {
          checkInStatus: { from: previousStatus || 'no-status', to: status },
        },
        metadata: {
          action: 'exhibitor_check_in',
          userId: user?.id,
          entryId,
          dogName: entry.dogName,
          className: classEntry.name,
          notes,
        },
      });
      return persistedVersion;
    },
    [persistCheckInStatus, user?.id, visibleEntries]
  );

  const readState = deriveAccountEntryReadState({
    hasUser: Boolean(user?.id),
    personId: personId ?? null,
    personIdentityState: entryPersonIdentityState,
    isPending:
      stateIdentityRef.current === currentIdentity ? visibleIsLoading : currentIdentity !== null,
    isError: visibleIsError,
    source: visibleSource,
  });

  return {
    entries: visibleEntries,
    balanceSummary: visibleBalanceSummary,
    source: visibleSource,
    identityState,
    readState,
    isLoading: visibleIsLoading,
    isError: visibleIsError,
    refreshing: visibleRefreshing,
    confirmedReads,
    lastConfirmedAt: visibleLastConfirmedAt,
    refreshEntries,
    updateEntryCheckIn,
  };
}
