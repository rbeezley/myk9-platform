import { withClassRefundAttribution } from '@/features/payments/classRefundAttribution';
import { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { supabase } from '@/services/database/supabaseClient';
import { useAuthContext } from '@/hooks/useAuthContext';
import { useReplicationSync } from '@/hooks/useReplicationSync';
import { logger } from '@/services/LoggingService';
import { getSecretaryShows, getShowById } from '@/services/database/shows';
import { listClassRefundEntryIds } from '@/services/database/show-payments';
import {
  getEntriesForShow,
  SECRETARY_ENTRIES_READ_ERROR,
  SECRETARY_SHOW_READ_ERROR,
} from '@/services/database/entries';
import type { CheckInStatus } from '@myk9/core';
import type {
  EntryManagementEntry,
  EntryManagementShow,
  EntryStats,
} from '@/types/entry-management-types';
import type { SecretaryEntry } from '@/services/database/entries';
import { EntryStatus } from '@/types/show-registration-types';
import {
  getEntryPaidAmount,
  mapEntryStatus,
  mapPaymentStatus,
  mapClassEntryStatus,
} from '@/utils/entryManagementUtils';
import { withEntryManagementMoneyRoots } from '@/features/financial/entryManagementMoneyRoots';
import { getEntryManagementCountSummary } from '@/utils/entryCountSelectors';
import { derivePullTiming, type PullRefundDecision } from '@/features/payments/pullReconciliation';
import { getEntryWindowTimezone } from '@/utils/entryWindowDate';
import { projectHandlerIdentity } from '@/features/registries/handlerIdentity';
import {
  entryDogName,
  entryDogRegisteredName,
  entryOwnerName,
  personName,
  withSavedOwnerNames,
} from '@/hooks/entryDisplayNames';
import { useUserStore } from '@/store/userStore';

interface UseEntryManagementDataReturn {
  // Auth
  user: ReturnType<typeof useAuthContext>['user'];
  hasRole: ReturnType<typeof useAuthContext>['hasRole'];

  // Shows
  shows: EntryManagementShow[];
  selectedShowId: string;
  setSelectedShowId: (id: string) => void;
  isLoadingShows: boolean;
  /**
   * Show resolution has finished: the show list loaded AND, for a deep link,
   * the direct `getShowById` fallback has settled. `isLoadingShows` alone is
   * NOT this -- it goes false while the fallback is still in flight, so gating
   * the page on it renders "No show selected" for a show that is about to
   * resolve. Any branch that concludes something from the ABSENCE of a
   * selected show must wait for this.
   */
  didResolveShow: boolean;
  /**
   * Show-resolution errors — the secretary's show list failed to read, or a
   * deep-linked show id could not be fetched. Distinct from `loadError`
   * (entries failed) and `error` (an action failed): here there is no show to
   * read entries for at all. Without this the page had no branch to render and
   * showed a blank tab, which reads as "this show is empty".
   */
  showError: string | null;
  loadShows: () => Promise<void>;
  /**
   * Re-runs the whole show-resolution sequence, including the deep-link
   * `getShowById` fallback. `loadShows()` on its own cannot recover a failed
   * deep link: that lookup is latched behind `didApplyInitial`, which is
   * already true by the time the error is on screen, so retrying with
   * `loadShows` merely cleared the error and left the page saying "No show
   * selected" for a show that does exist.
   */
  retryShowResolution: () => void;

  // Entries
  entries: EntryManagementEntry[];
  setEntries: React.Dispatch<React.SetStateAction<EntryManagementEntry[]>>;
  isLoading: boolean;
  /** Show whose entries have completed at least one successful load. */
  loadedEntriesShowId: string | null;
  /**
   * Action errors — failures from `useEntryManagementActions` (export,
   * bulk status, comp/uncomp, etc.). Rendered inline at the top of
   * the page so the entries table stays usable. NOT used to gate
   * main-content render; see `loadError` for that.
   */
  error: string | null;
  setError: (error: string | null) => void;
  /**
   * Load errors — failures from `loadEntries` itself. Separated from
   * `error` so a one-off action failure doesn't hide a successfully
   * loaded entries table behind a "Couldn't load entries" card.
   * Set to `null` at the start of each `loadEntries` call.
   */
  loadError: string | null;
  loadEntries: (showId: string) => Promise<void>;

  // Computed
  stats: EntryStats;
  tabCounts: {
    all: number;
    pending: number;
    accepted: number;
    waitlist: number;
    issues: number;
  };

  // Email log
  lastEmailedMap: Record<string, string>;
  refreshEmailLog: (regIds: string[]) => Promise<void>;
}

const LAST_SHOW_KEY = 'myk9show:entryMgmt:lastShowId';

export function mapSecretaryEntryToEntryManagementEntry(
  entry: SecretaryEntry,
  entryCloseDate?: string | null,
  entryCloseTime?: string | null,
  entryWindowTimeZone?: string | null
): EntryManagementEntry {
  // MYK9-824: `entries.handler_id` can point to a person whose name does not
  // match the printed `handler` text (a mail-in typed handler the RPC could
  // not resolve, or a rename that left the FK stale — MYK9-665). Preferring
  // the joined `handler_person` over the text, as this used to, shows THAT
  // person's name here instead of the one the paperwork prints. Route through
  // the same name-matched resolver the catalog/scoresheet use so this page
  // never disagrees with what was actually typed.
  const handlerIdentity = projectHandlerIdentity({
    assignedHandlerName: entry.handler,
    assignedHandlerId: entry.handler_id,
    assignedHandlerPerson: entry.handler_person,
    ownerPerson: entry.dog?.owner ?? null,
  });
  const dogRegisteredName = entryDogRegisteredName(entry);

  return {
    id: entry.id,
    registrationId: entry.registration?.id ?? entry.registration_id ?? '',
    entryNumber: entry.armband || entry.id.slice(0, 8).toUpperCase(),
    showId: entry.show_id || '',
    dogId: entry.dog_id || '',
    dogName: entryDogName(entry),
    ...(dogRegisteredName ? { dogRegisteredName } : {}),
    ownerName: entryOwnerName(entry),
    ownerEmail: entry.dog?.owner?.email ?? '',
    handlerName: handlerIdentity.name || 'Not specified',
    handlerPersonName: personName(entry.handler_person),
    handlerId: entry.handler_id,
    handlerAuthUserId: entry.handler_person?.auth_user_id ?? null,
    ownerId: entry.dog?.owner?.id ?? null,
    ownerAuthUserId: entry.dog?.owner?.auth_user_id ?? null,
    classes: entry.class
      ? [
          {
            id: entry.id,
            classId: entry.class_id,
            name: entry.class.name || 'Unknown Class',
            number: entry.class.class_number || '',
            ...(entry.class.element ? { element: entry.class.element } : {}),
            ...(entry.class.level ? { level: entry.class.level } : {}),
            fee: entry.entry_fee || 0,
            ...(entry.jump_height ? { jumpHeight: entry.jump_height } : {}),
            ...(entry.trial?.trial_type ? { trialType: entry.trial.trial_type } : {}),
            ...(entry.trial_id ? { trialId: entry.trial_id } : {}),
            ...(entry.trial?.trial_date ? { trialDate: entry.trial.trial_date } : {}),
            ...(entry.trial?.trial_number ? { trialNumber: entry.trial.trial_number } : {}),
            handlerId: entry.handler_id,
            status: mapClassEntryStatus(entry.entry_status),
            // MYK9-632: WHICH withdrawal. Already loaded on the entry below;
            // the class row carries it so the Edit Entry sheet needs no read of
            // its own to say what the card behind it already says.
            withdrawalReasonCode: entry.withdrawal_reason_code ?? null,
            checkInStatus: (entry.check_in_status as CheckInStatus) ?? 'no-status',
            checkInPulledBy: entry.check_in_pulled_by ?? null,
          },
        ]
      : [],
    totalFee: entry.entry_fee || 0,
    ...(entry.discount_amount ? { discountAmount: entry.discount_amount } : {}),
    paidAmount: getEntryPaidAmount({
      paymentStatus: mapPaymentStatus(entry.payment_status),
      enrollmentPaymentStatus:
        entry.registration?.payment_status != null
          ? mapPaymentStatus(entry.registration.payment_status)
          : null,
      totalFee: entry.entry_fee || 0,
      refundAmount: entry.refund_amount ?? null,
      cardPaid: entry.card_paid === true,
    }),
    // MYK9-639: the supersession link, so every count, total, badge and gate on
    // this page follows a move-up back to the entry that holds the money. Typed
    // on `SecretaryEntry`, not cast off it -- the cast that used to be here is
    // exactly why nobody noticed that neither read path emitted the column.
    movedFromEntryId: entry.moved_from_entry_id ?? null,
    ...(entry.awaiting_registration_number === true && { awaitingRegistrationNumber: true }),
    ...(entry.saved_on_device_only === true && { savedOnDeviceOnly: true }),
    // MYK9-3791: a replaced expired offer is history, not a decision still to make.
    entryStatus: entry.superseded_offer ? EntryStatus.REJECTED : mapEntryStatus(entry.entry_status),
    rawEntryStatus: entry.entry_status ?? null,
    ...(entry.superseded_offer && { supersededOffer: true as const }),
    isScored: entry.is_scored ?? null,
    isInRing: entry.is_in_ring ?? null,
    resultStatus: entry.result_status ?? null,
    paymentStatus: mapPaymentStatus(entry.payment_status),
    rawPaymentStatus: entry.payment_status ?? null,
    submittedAt: entry.submitted_at
      ? new Date(entry.submitted_at)
      : new Date(entry.created_at || Date.now()),
    lastUpdated: new Date(entry.updated_at || Date.now()),
    ...(entry.special_requests ? { notes: entry.special_requests } : {}),
    ...(entry.armband ? { armbandNumber: entry.armband } : {}),
    ...(entry.registration?.confirmation_number != null
      ? { confirmationNumber: entry.registration.confirmation_number }
      : {}),
    ...(entry.registration?.payment_status != null
      ? { enrollmentPaymentStatus: mapPaymentStatus(entry.registration.payment_status) }
      : {}),
    ...(entry.registration?.payment_reference != null
      ? { enrollmentPaymentReference: entry.registration.payment_reference }
      : {}),
    enrollmentPayerId: entry.registration?.handler_id ?? null,
    enrollmentTotalAmount: entry.registration?.total_amount ?? null,
    enrollmentPaidAmount: entry.registration?.paid_amount ?? null,
    enrollmentCardCoveredCents: entry.registration?.card_covered_cents ?? null,
    // withdrawal_reason and refund fields populated after migration 175/176 pushed
    ...(entry.withdrawal_reason ? { withdrawalReason: entry.withdrawal_reason } : {}),
    withdrawalReasonCode: entry.withdrawal_reason_code ?? null,
    ...(entry.registration?.refund_amount != null
      ? { enrollmentRefundAmount: entry.registration.refund_amount }
      : {}),
    ...(entry.registration?.refund_notes != null
      ? { enrollmentRefundNotes: entry.registration.refund_notes }
      : {}),
    ...(entry.registration?.refunded_at != null
      ? { enrollmentRefundedAt: entry.registration.refunded_at }
      : {}),
    // Comp state. Persisted, and selected by both read paths, but never mapped
    // until now -- so it survived only as an optimistic local patch and was
    // dropped by every reload.
    ...(entry.comped != null ? { comped: entry.comped } : {}),
    ...(entry.comped_reason ? { compedReason: entry.comped_reason } : {}),
    // Entry-level Stripe payment/refund state (migration 20260609220000)
    paymentMethod: entry.payment_method ?? null,
    refundAmount: entry.refund_amount ?? null,
    ...(entry.club_refunded_amount ? { clubRefundedAmount: entry.club_refunded_amount } : {}),
    ...(entry.card_paid === true ? { cardPaid: true } : {}),
    refundedAt: entry.refunded_at ?? null,
    stripePaymentIntentId: entry.stripe_payment_intent_id ?? null,
    // MYK9-632: the free-text note belongs to either act. `withdrawalReasonCode`
    // above carries the enumerated WITHDRAWAL reason; this is the note beside it.
    pullReason:
      entry.entry_status === 'scratched' || entry.entry_status === 'withdrawn'
        ? (entry.withdrawal_reason ?? null)
        : null,
    pulledAt: entry.withdrawn_at ?? null,
    // Unset while the show's zone is unknown (its trials have not replicated): the entered
    // trial's zone is not the show's, so any suggestion built on it could be wrong.
    pullTiming:
      entry.entry_status === 'scratched' && entryWindowTimeZone
        ? derivePullTiming({
            pulledAt: entry.withdrawn_at,
            entryCloseDate,
            entryCloseTime,
            // The show's entry-window zone (first trial), as the server resolves the close.
            timeZone: entryWindowTimeZone,
          })
        : null,
    refundDecision: (entry.refund_decision as PullRefundDecision | null) ?? null,
    ...(entry.refund_decision_unknown === true ? { refundDecisionUnknown: true } : {}),
  };
}

interface EntryManagementShowRow {
  id: string;
  name: string | null;
  start_date: string | null;
  end_date: string | null;
  entry_close_date: string | null;
  entry_close_time?: string | null;
  trials?: EntryManagementShow['trials'];
}

/**
 * Custom hook for managing entry data loading
 * Extracted from EntryManagementPage.tsx as part of DEBT-002 refactoring
 */
export function useEntryManagementData(
  initialShowId?: string,
  /** False for a card that reads a show in the background: it must not become the Entries page's remembered show. */
  { rememberShow = true }: { rememberShow?: boolean } = {}
): UseEntryManagementDataReturn {
  const { user, hasRole } = useAuthContext();
  const { status: syncStatus, triggerSync } = useReplicationSync();
  const entriesSyncStatusRef = useRef(syncStatus.tablesStatus.entries);
  entriesSyncStatusRef.current = syncStatus.tablesStatus.entries;

  // Show selection — resolve from URL param, localStorage, or empty.
  // Defer applying until shows load so the Select can resolve the display name.
  const [shows, setShows] = useState<EntryManagementShow[]>([]);
  const showsRef = useRef<EntryManagementShow[]>([]);
  const [selectedShowId, setSelectedShowId] = useState<string>('');
  const [isLoadingShows, setIsLoadingShows] = useState(true);
  const [didApplyInitial, setDidApplyInitial] = useState(false);
  // Show-RESOLUTION errors, distinct from `loadError` (entries) and `error`
  // (actions). `loadShows` and the `getShowById` deep-link fallback used to
  // swallow their failures into the logger, leaving `shows: []` and
  // `selectedShowId: ''` with `isLoadingShows: false` — a state none of the
  // page's render branches matched, so the tab rendered nothing at all. An
  // unresolved show is its own state; it is never "this show is empty".
  const [showError, setShowError] = useState<string | null>(null);

  // Entry data
  const [heldEntries, setEntries] = useState<EntryManagementEntry[]>([]);
  // MYK9-2265: owner names follow the saved directory when it rehydrates after mapping.
  const savedUsers = useUserStore(state => state.users);
  const entries = useMemo(
    () => withSavedOwnerNames(heldEntries, savedUsers) as EntryManagementEntry[],
    [heldEntries, savedUsers]
  );
  const [isLoading, setIsLoading] = useState(false);
  const [loadedEntriesShowId, setLoadedEntriesShowId] = useState<string | null>(null);
  // The show whose rows are on screen, read inside `loadEntries` without re-creating it.
  const shownShowIdRef = useRef<string | null>(null);
  // Each load's number. Only the newest may write: a slow read of the previous show finishing
  // after a switch would otherwise put that show's entries under this one.
  const latestLoadRef = useRef(0);
  // Action errors (multiplexed channel — see interface doc).
  const [error, setError] = useState<string | null>(null);
  // Load-specific errors (only set by `loadEntries`; never by actions).
  const [loadError, setLoadError] = useState<string | null>(null);
  const requestedEmptyReplicaSyncFor = useRef<string | null>(null);
  const reloadedAfterSyncKey = useRef<string | null>(null);

  const loadShows = useCallback(async () => {
    setIsLoadingShows(true);
    setShowError(null);
    try {
      const { data, error: queryError } = await getSecretaryShows(user?.id || '');
      if (queryError) {
        setShowError(SECRETARY_SHOW_READ_ERROR);
        logger.error('Error loading shows:', 'secretary', {}, queryError as Error);
      } else {
        const nextShows = data || [];
        showsRef.current = nextShows;
        setShows(nextShows);
      }
    } catch (err) {
      setShowError(SECRETARY_SHOW_READ_ERROR);
      logger.error('Error loading shows:', 'secretary', {}, err as Error);
    } finally {
      setIsLoadingShows(false);
    }
  }, [user?.id]);

  const loadEntries = useCallback(async (showId: string) => {
    // A reload of the show already on screen (after every replica sync, or an action's refresh)
    // keeps its rows. Flipping to the loading skeleton unmounted the whole list a few times a
    // minute while the secretary worked, losing scroll position, focus and any open menu.
    if (shownShowIdRef.current !== showId) setIsLoading(true);
    setLoadError(null);
    const load = ++latestLoadRef.current;
    const superseded = () => load !== latestLoadRef.current;
    try {
      const { data, error: queryError } = await getEntriesForShow(showId);
      if (superseded()) return;

      if (queryError) {
        // A failed load leaves nothing trustworthy on screen, so a retry shows the loading state.
        shownShowIdRef.current = null;
        setLoadError(SECRETARY_ENTRIES_READ_ERROR);
        logger.error('Error loading entries:', 'secretary', {}, queryError as Error);
        return;
      }

      // Transform database entries to UI format
      // SecretaryEntry is a flat row (one per class entry), not a grouped structure
      let closingShow = showsRef.current.find(show => show.id === showId);
      if (closingShow && !closingShow.trials?.length) {
        // The cached show had no trials yet; they may have replicated since. Re-read the shows
        // so the pull suggestion has the show's zone (it stays unset while the zone is unknown).
        const refreshed = await getSecretaryShows('').catch(() => null);
        if (superseded()) return;
        const fresh = !refreshed?.error
          ? refreshed?.data?.find(show => show.id === showId)
          : undefined;
        if (fresh?.trials?.length) {
          // Swap in only this show's row: a deep-linked show is not in the list this returns.
          const nextShows = showsRef.current.map(show => (show.id === showId ? fresh : show));
          showsRef.current = nextShows;
          setShows(nextShows);
          closingShow = fresh;
        }
      }
      const entryCloseDate = closingShow?.entry_close_date ?? null;
      const entryCloseTime = closingShow?.entry_close_time ?? null;
      const entryWindowTimeZone = closingShow?.trials?.length
        ? getEntryWindowTimezone(closingShow.trials)
        : null;
      // MYK9-639: resolve each run's money root ONCE, here, so every predicate,
      // badge, gate and total downstream reads the fee and payment the exhibitor
      // actually made rather than the money-neutral row a move-up created.
      // MYK9-2806: which classes a one-class desk refund named. Online, like the form money it
      // sits beside; unread, a class refund shows as refunded on its form, which is still true.
      const classRefundedIds = await listClassRefundEntryIds(showId).catch((err: unknown) => {
        logger.warn('Could not read class refunds', 'secretary', {}, err as Error);
        return new Set<string>();
      });
      if (superseded()) return;
      const transformedEntries: EntryManagementEntry[] = withClassRefundAttribution(
        withEntryManagementMoneyRoots(
          ((data || []) as SecretaryEntry[]).map(entry =>
            mapSecretaryEntryToEntryManagementEntry(
              entry,
              entryCloseDate,
              entryCloseTime,
              entryWindowTimeZone
            )
          )
        ),
        classRefundedIds
      );

      setEntries(transformedEntries);
      const loadedShowId =
        transformedEntries.length > 0 || entriesSyncStatusRef.current === 'success' ? showId : null;
      shownShowIdRef.current = loadedShowId;
      setLoadedEntriesShowId(loadedShowId);
    } catch (err) {
      if (superseded()) return;
      shownShowIdRef.current = null;
      setLoadError(SECRETARY_ENTRIES_READ_ERROR);
      logger.error('Error loading entries:', 'secretary', {}, err as Error);
    } finally {
      if (!superseded()) setIsLoading(false);
    }
  }, []);

  // Load shows on mount
  useEffect(() => {
    loadShows();
  }, [loadShows]);

  const retryShowResolution = useCallback(() => {
    setShowError(null);
    setDidApplyInitial(false);
    void loadShows();
  }, [loadShows]);

  // Apply initial show: URL param > localStorage > none.
  // URL deep links must work even when the local replicated show cache is stale.
  useEffect(() => {
    if (didApplyInitial) return;
    const candidate = initialShowId || localStorage.getItem(LAST_SHOW_KEY) || '';

    if (!candidate) {
      if (!isLoadingShows) setDidApplyInitial(true);
      return;
    }

    // Let the scoped secretary list resolve before falling back to a direct
    // show lookup. This avoids racing loadShows and dropping the linked show
    // (and its entry-close date) from the mirrored ref.
    if (isLoadingShows) return;

    if (shows.some(s => s.id === candidate)) {
      setSelectedShowId(candidate);
      setDidApplyInitial(true);
      return;
    }

    if (!initialShowId) {
      if (!isLoadingShows) setDidApplyInitial(true);
      return;
    }

    let cancelled = false;
    void (async () => {
      const { data, error: showQueryError } = await getShowById(initialShowId);
      if (cancelled) return;

      // A deep-linked show that neither the scoped list nor the direct lookup
      // can resolve leaves `selectedShowId` empty. Without an error here the
      // page has nothing to render and reads as "this show is empty".
      if (showQueryError || !data?.id) {
        setShowError(SECRETARY_SHOW_READ_ERROR);
      }

      if (data?.id) {
        const row = data as EntryManagementShowRow;
        const linkedShow: EntryManagementShow = {
          id: row.id,
          name: row.name,
          start_date: row.start_date,
          end_date: row.end_date,
          entry_close_date: row.entry_close_date,
          entry_close_time: row.entry_close_time ?? null,
          trials: row.trials ?? null,
        };
        const nextShows = showsRef.current.some(show => show.id === linkedShow.id)
          ? showsRef.current
          : [linkedShow, ...showsRef.current];
        showsRef.current = nextShows;
        setShows(nextShows);
        setSelectedShowId(initialShowId);
      }

      setDidApplyInitial(true);
    })();

    return () => {
      cancelled = true;
    };
  }, [didApplyInitial, initialShowId, isLoadingShows, shows]);

  // Persist selection to localStorage so sidebar navigation remembers it
  useEffect(() => {
    if (rememberShow && selectedShowId) {
      localStorage.setItem(LAST_SHOW_KEY, selectedShowId);
    }
  }, [rememberShow, selectedShowId]);

  // Load entries when show changes
  useEffect(() => {
    if (selectedShowId) {
      loadEntries(selectedShowId);
    } else {
      // No show: a read still in flight must not land afterwards.
      latestLoadRef.current += 1;
      setIsLoading(false);
      setEntries([]);
      shownShowIdRef.current = null;
      setLoadedEntriesShowId(null);
    }
  }, [selectedShowId, loadEntries]);

  const entriesSyncStatus = syncStatus.tablesStatus.entries;
  const entriesSyncAt = syncStatus.lastSyncAt?.getTime() ?? null;

  useEffect(() => {
    // A cold replica can make the initial online fallback fail (for example,
    // when authenticated direct `entries` reads are column-restricted). Keep
    // the one-shot sync recovery active even when that first load surfaced an
    // error; a successful sync will invalidate the load error on the reload
    // below and hydrate the secretary table from the replicated result view.
    if (!selectedShowId || isLoading || entries.length > 0) {
      if (!selectedShowId || entries.length > 0) {
        requestedEmptyReplicaSyncFor.current = null;
      }
      return;
    }

    if (entriesSyncStatus === 'idle' && requestedEmptyReplicaSyncFor.current !== selectedShowId) {
      requestedEmptyReplicaSyncFor.current = selectedShowId;
      void triggerSync();
    }
  }, [entries.length, entriesSyncStatus, isLoading, loadError, selectedShowId, triggerSync]);

  useEffect(() => {
    if (!selectedShowId || !entriesSyncAt || entriesSyncStatus !== 'success') return;

    const syncKey = `${selectedShowId}:${entriesSyncAt}`;
    if (reloadedAfterSyncKey.current === syncKey) return;

    reloadedAfterSyncKey.current = syncKey;
    void loadEntries(selectedShowId);
  }, [entriesSyncAt, entriesSyncStatus, loadEntries, selectedShowId]);

  const { stats, tabCounts } = useMemo(() => getEntryManagementCountSummary(entries), [entries]);

  // Email log: map of registrationId → most recent decision email sent_at
  const [lastEmailedMap, setLastEmailedMap] = useState<Record<string, string>>({});
  const lastEmailedFetchedFor = useRef<string | null>(null);

  const refreshEmailLog = useCallback(async (regIds: string[]) => {
    if (regIds.length === 0) return;
    const { data } = await supabase
      .from('email_log')
      .select('related_id, created_at')
      .in('related_id', regIds)
      .eq('email_type', 'entry_decision')
      .order('created_at', { ascending: false });
    if (!data) return;
    const map: Record<string, string> = {};
    for (const row of data) {
      if (row.related_id && !map[row.related_id]) {
        map[row.related_id] = row.created_at;
      }
    }
    setLastEmailedMap(map);
  }, []);

  useEffect(() => {
    const regIds = [...new Set(entries.map(e => e.registrationId).filter(Boolean))];
    const key = regIds.sort().join(',');
    if (key === lastEmailedFetchedFor.current) return;
    lastEmailedFetchedFor.current = key;
    refreshEmailLog(regIds);
  }, [entries, refreshEmailLog]);

  return {
    user,
    hasRole,
    shows,
    selectedShowId,
    setSelectedShowId,
    isLoadingShows,
    didResolveShow: didApplyInitial,
    showError,
    loadShows,
    retryShowResolution,
    entries,
    setEntries,
    isLoading,
    loadedEntriesShowId,
    error,
    setError,
    loadError,
    loadEntries,
    stats,
    tabCounts,
    lastEmailedMap,
    refreshEmailLog,
  };
}
