/**
 * ReplicationSyncProvider - Orchestrates sync for replicated tables
 *
 * Phase 2.2: Wire up sync() method calls
 *
 * This provider:
 * 1. Triggers initial sync on app startup (when online)
 * 2. Triggers sync when network status changes from offline to online
 * 3. Provides sync status to the app
 *
 * Uses @myk9/replication package for offline-first data sync.
 */

import { requestScheduler } from '@/services/database/requestScheduler';
import { adoptHeldRingsideScoresForLiveClaim } from '@/services/replication/heldRingsideScores';
import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { useQueueBacklogNotice } from '@/hooks/useQueueBacklogNotice';
import { useStoreSubscriptions } from '@/hooks/useStoreSubscriptions';
import { resolveSessionUser } from '@/hooks/authSessionUser';
import { scheduleReconnectSync } from './scheduleReconnectSync';
import { logger } from '@/services/LoggingService';
import { notifications } from '@/lib/notifications';
import {
  ReplicationSyncActionsContext,
  ReplicationSyncStatusContext,
} from '@/context/ReplicationSyncContext';
import {
  ReplicatedTable,
  abortableWait,
  configureConflictSurfacing,
  isShortOnlyFailure,
  configureRemoteCountCadence,
  markRealtimeReconnected,
  type ChangeProbeAnswer,
  type ReplicationConflictEventDetail,
  type UploadCompleteEventDetail,
} from '@myk9/replication';
import { toast } from 'sonner';
import { createConcurrencyLimiter } from './createConcurrencyLimiter';
import { ensureAuthenticatedEntryResultReplicaVersion } from './entryResultReplicaVersion';
import {
  clearSavedData,
  finishFirstDownload,
  isFirstDownload,
  resetFirstDownload,
  runInBatches,
  waitBeforeFirstDownload,
} from '@/features/first-download/firstDownload';
import { showConflictNotice } from './conflictNotice';
import { showFailedWriteNotice } from './failedWriteNotice';
import { showConflictSurfacingEnabled } from '@/features/show-presence/conflictSurfacingFlag';
import { features } from '@/config/features';
import { supabase } from '@/services/database/supabaseClient';

// Import replicated table singletons
import { replicatedShowsTable } from '@/services/replication/ReplicatedShowsTable';
import { replicatedTrialsTable } from '@/services/replication/ReplicatedTrialsTable';
import { replicatedClassesTable } from '@/services/replication/ReplicatedClassesTable';
import { replicatedEntriesTable } from '@/services/replication/ReplicatedEntriesTable';
import { MOVE_UP_ENTRY_RPC } from '@/services/replication/moveUpEntryRpc';
import { replicatedDogsTable } from '@/services/replication/ReplicatedDogsTable';
import { replicatedDogRegistrationsTable } from '@/services/replication/ReplicatedDogRegistrationsTable';
import { replicatedShowDeskPeopleTable } from '@/services/replication/ReplicatedShowDeskPeopleTable';
import { replicatedClubsTable } from '@/services/replication/ReplicatedClubsTable';
import { replicatedJudgeAssignmentsTable } from '@/services/replication/ReplicatedJudgeAssignmentsTable';
import { replicatedArmbandsTable } from '@/services/replication/ReplicatedArmbandsTable';
import { replicatedWaitlistEntriesTable } from '@/services/replication/ReplicatedWaitlistEntriesTable';
import { replicatedPaperworkPrintsTable } from '@/services/replication/ReplicatedPaperworkPrintsTable';
import { isAbortSyncError } from '@/services/replication/syncErrorUtils';
import {
  invalidateEnrichmentForUpload,
  invalidatesClassEnrichment,
} from '@/services/replication/classJudgePick';
import { requestPersistentStorage } from '@/lib/persistentStorage';
import { mutationManager } from '@/services/replication/sharedMutationManager';
import type { SyncFailedEventDetail } from './replicationSyncFormatters';
import { withoutListedScores } from '@/features/at-show/scoresNotSent/scoresNotSentFilter';
import { withoutDeskPayments } from '@/features/payments/deskPayments/deskPaymentNotice';
import {
  isPasscodeRegeneratedMessage,
  revokeRingsidePasscodeAccess,
} from '@/features/at-show/ringsidePasscodeRevocation';
import {
  formatDownloadFailureToast,
  hasPermanentScoreAuthorizationFailure,
  splitSyncFailures,
  DOWNLOAD_SYNC_FAILURE_TOAST_ID,
  downloadFollowUpDelayMs,
} from './replicationSyncFormatters';
import { markOnline } from './syncCadence';
import { runPassWithMountedShows, useSyncPassScheduler } from './useSyncPassScheduler';
import { createPostUploadPass } from './postUploadPass';
import { noteScopedRead, queueTarget, unreadTargets } from './scopedReadLedger';
import { useDiscardRevertCacheSync } from './useDiscardRevertCacheSync';
import { useRegistrationsReplicaCacheSync } from './useRegistrationsReplicaCacheSync';
import {
  classifyTableSyncResults,
  nextReplicaWarmth,
  tallyDownloadFailures,
  createTablesStatus,
  shouldRequestPostUploadSync,
  type TableSyncStatus,
} from './replicationSyncStatus';
import {
  invalidatePostSyncQueries,
  invalidateSyncedTable,
  invalidateOpenSpotFigures,
  refetchShowEntriesAfterScopedSync,
} from './showEntriesPostSync';
import { registerShortReplicaReporter } from '@/services/observability/shortReplicaAlert';
import { probeTableChanges } from '@/services/replication/changeProbe';
import { getRingsideUploadSyncTargets, type UploadSyncTarget } from './ringsideUploadSyncTargets';
import { targetsForUploadedEntryInserts } from './showScopeTargets';
import { announceScopedSyncComplete } from './scopedSyncComplete';

// One reporter for every table sync, whoever calls it (MYK9-2254).
registerShortReplicaReporter();

interface SyncStatus {
  isSyncing: boolean;
  lastSyncAt: Date | null;
  /** The last finished pass that was not targeted at named tables (MYK9-3217). */
  lastFullSyncAt?: Date | null;
  error: string | null;
  tablesStatus: Record<string, TableSyncStatus>;
}

interface ReplicationSyncProviderProps {
  children: React.ReactNode;
  /**
   * Optional replication scope. The meaning is table-specific: entries/trials
   * use show id, classes use trial id, dogs use owner id, and an empty scope
   * means "sync the globally visible/account-visible rows" for tables that
   * support unscoped sync.
   */
  syncScopeId?: string;
  /** Whether to sync automatically on startup */
  autoSync?: boolean;
  /** Whether to sync when coming back online */
  syncOnReconnect?: boolean;
}

// All replicated tables with their names
export const REPLICATED_TABLES = [
  { name: 'shows', table: replicatedShowsTable },
  { name: 'trials', table: replicatedTrialsTable },
  { name: 'classes', table: replicatedClassesTable },
  { name: 'entries', table: replicatedEntriesTable },
  { name: 'dogs', table: replicatedDogsTable },
  { name: 'dog_registrations', table: replicatedDogRegistrationsTable },
  { name: 'people', table: replicatedShowDeskPeopleTable },
  { name: 'clubs', table: replicatedClubsTable },
  { name: 'judge_assignments', table: replicatedJudgeAssignmentsTable },
  { name: 'armbands', table: replicatedArmbandsTable },
  { name: 'waitlist_entries', table: replicatedWaitlistEntriesTable },
  { name: 'paperwork_prints', table: replicatedPaperworkPrintsTable },
] as const;

/** MYK9-3015: table downloads one device runs in parallel during a pass. */
export const MAX_PARALLEL_TABLE_DOWNLOADS = 4;

const REPLICATED_TABLE_NAMES = REPLICATED_TABLES.map(({ name }) => name);
const REPLICATED_TABLE_NAME_SET: ReadonlySet<string> = new Set(REPLICATED_TABLE_NAMES);

// Connect the shared MutationManager (owned by sharedMutationManager.ts so
// hooks can import it read-only) to all replicated tables.
for (const { table } of REPLICATED_TABLES) {
  table.setMutationManager(mutationManager);
}

// Configure Phase 4 conflict surfacing at module load — evaluated once so the
// flag state at startup governs the full session (consistent with kill-switch use).
configureConflictSurfacing(showConflictSurfacingEnabled());

// MYK9-1301: the per-table remote row count runs on a cadence; the flag's OFF
// state counts on every pass again.
configureRemoteCountCadence({ everyPass: !features.replicationCountCadence });

/**
 * A full re-sync triggered by an empty replica that metadata says previously held
 * rows is an unexpected eviction/heal — the silent failure mode the
 * server-authoritative watermark fix guards against. A recurring warning here
 * means a client keeps losing its replica between sessions, which is worth
 * investigating. Shared by both sync paths (single-table + full sync).
 */
function warnRecoveredFromEmptyReplica(tableName: string): void {
  logger.warn('Replica recovered from unexpected empty state', 'replication', { tableName });
}

export const ReplicationSyncProvider: React.FC<ReplicationSyncProviderProps> = ({
  children,
  syncScopeId = '',
  autoSync = true,
  syncOnReconnect = true,
}) => {
  const { isOnline } = useNetworkStatus();
  const queryClient = useQueryClient();
  useDiscardRevertCacheSync();
  useRegistrationsReplicaCacheSync();
  const wasOffline = useRef(false);
  const hasInitialSynced = useRef(false);
  const triggerSyncRef = useRef<
    ((targets?: UploadSyncTarget[], onlyTables?: readonly string[]) => Promise<void>) | undefined
  >(undefined);
  const pendingUploadTargets = useRef(new Map<string, UploadSyncTarget>());
  const scopedSyncInFlight = useRef(false);
  const pendingFullSync = useRef(false);
  /** True once the pass in flight has started reading tables (MYK9-3633). */
  const passIsReading = useRef(false);
  // MYK9-3015: one limiter per provider (one per device) shared by passes and single-table syncs.
  const tableDownloadLimiter = useMemo(
    () => createConcurrencyLimiter(MAX_PARALLEL_TABLE_DOWNLOADS),
    []
  );
  const syncInFlightRef = useRef(false);
  // MYK9-3207: the last FULL pass finished with every table downloaded (a scoped pass never changes it).
  const replicaWarmRef = useRef(false);
  // MYK9-3207: bumps whenever the signed-in user changes, so warmth never outlives or crosses an account.
  const lastAuthUserIdRef = useRef<string | null>(null);
  const authGenerationRef = useRef(0);
  const passControllerRef = useRef<AbortController | null>(null);
  const failedDownloadTablesRef = useRef<Set<string>>(new Set());
  // The failures the download toast currently names, so a retry of some tables keeps the rest.
  const toastedFailuresRef = useRef<Map<string, { name: string; error: string }>>(new Map());
  const downloadFollowUpTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const failedSyncToastIdsRef = useRef<string[]>([]);

  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const prevIsAuthenticated = useRef(false);
  const syncDeferredForSessionRef = useRef(false);

  // A read still queued was built for the old user and never dispatches under the next one. It is
  // rejected as an abort, and the running pass is aborted with it, so the cancelled tables read as
  // a cancelled pass and not as download failures (no toast, no follow-up pass).
  const cancelPassForAccountChange = () => {
    passControllerRef.current?.abort();
    requestScheduler.cancelQueued(new DOMException('Account changed', 'AbortError'));
  };

  // INITIAL_SESSION fires on subscribe with the current session (null for guests),
  // so getSession() is not needed — onAuthStateChange covers both initial state and changes.
  useEffect(() => {
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      // A null session that is not SIGNED_OUT is a refresh that failed offline, not a sign-out:
      // queued changes keep their owner and send on reconnect (MYK9-1992).
      const resolvedUser = resolveSessionUser(event, session);
      setIsAuthenticated(!!resolvedUser);
      const resolvedUserId = resolvedUser?.id ?? null;
      if (resolvedUserId !== lastAuthUserIdRef.current) {
        // A direct account switch fires SIGNED_IN with no SIGNED_OUT; a pass already running for
        // the old user must not warm the new one.
        if (lastAuthUserIdRef.current !== null) cancelPassForAccountChange();
        lastAuthUserIdRef.current = resolvedUserId;
        authGenerationRef.current += 1;
        replicaWarmRef.current = false;
        resetFirstDownload();
      }
      // One user's download-failure history never carries to the next (MYK9-2748).
      if (event === 'SIGNED_OUT') {
        cancelPassForAccountChange();
        clearSavedData();
        replicaWarmRef.current = false;
        failedDownloadTablesRef.current = new Set();
        toastedFailuresRef.current.clear();
        if (downloadFollowUpTimerRef.current) clearTimeout(downloadFollowUpTimerRef.current);
        downloadFollowUpTimerRef.current = null;
      }
      // The refresh that was failing has landed (or a sign-in did): run the sync deferred for want of
      // a session. A reconnect needs no case here: its own trigger re-reads the session.
      if (
        (event === 'TOKEN_REFRESHED' || event === 'SIGNED_IN') &&
        syncDeferredForSessionRef.current
      ) {
        syncDeferredForSessionRef.current = false;
        void triggerSyncRef.current?.();
      }
    });
    return () => subscription.unsubscribe();
  }, []);

  // Subscribe all Zustand stores to replicated table changes
  useStoreSubscriptions();

  const [status, setStatus] = useState<SyncStatus>({
    isSyncing: false,
    lastSyncAt: null,
    lastFullSyncAt: null,
    error: null,
    tablesStatus: createTablesStatus(REPLICATED_TABLE_NAMES, 'idle'),
  });

  // MYK9-2906: tables whose first download this session already refreshed their queries early.
  const publishedTablesRef = useRef(new Set<string>());
  const publishTableSynced = useCallback(
    (name: string, since?: number) => {
      setStatus(prev => ({ ...prev, tablesStatus: { ...prev.tablesStatus, [name]: 'success' } }));
      // MYK9-3883: the early refresh is for a table the device did not hold yet. One it already
      // holds is on screen, so refreshing it here and again at the end of the pass sent each of
      // its reads twice. A new show must still reach the ringside boundary at once (MYK9-2915).
      if (since && name !== 'shows') return;
      // Only the table's own key, on its first download: joined reads (show entries, judge
      // assignments, premium affiliations) wait for the end-of-pass invalidation, so they never
      // read a half-downloaded set of tables. MYK9-2915: the whole 'shows' prefix also reaches
      // Show Desk's joined show-entries reads, so a landed show row refreshes only the ringside
      // boundary's own key (it must see a freshly cached show without waiting on armbands).
      if (publishedTablesRef.current.has(name)) return;
      publishedTablesRef.current.add(name);
      void queryClient.invalidateQueries({
        queryKey: name === 'shows' ? ['shows', 'at-show', 'ringside-boundary'] : [name],
      });
    },
    [queryClient]
  );

  /**
   * Sync a single table
   */
  const syncTable = useCallback(
    async (tableName: string) => {
      const tableConfig = REPLICATED_TABLES.find(t => t.name === tableName);
      if (!tableConfig) {
        logger.warn('Unknown table', 'replication', { tableName });
        return;
      }

      setStatus(prev => ({
        ...prev,
        tablesStatus: { ...prev.tablesStatus, [tableName]: 'syncing' },
      }));

      try {
        const result = await tableDownloadLimiter.run(() => tableConfig.table.sync(syncScopeId));

        if (result.success) {
          logger.info('Table synced', 'replication', {
            tableName,
            rowsAffected: result.rowsAffected,
            operation: result.operation,
            since: result.since,
          });
          if (result.recoveredFromEmptyReplica) {
            warnRecoveredFromEmptyReplica(tableName);
          }
          invalidateSyncedTable(queryClient, tableName);
          setStatus(prev => ({
            ...prev,
            tablesStatus: { ...prev.tablesStatus, [tableName]: 'success' },
          }));
        } else {
          logger.error('Table sync failed', 'replication', { tableName, error: result.error });
          setStatus(prev => ({
            ...prev,
            tablesStatus: { ...prev.tablesStatus, [tableName]: 'error' },
          }));
        }
      } catch (error) {
        logger.error('Table sync error', 'replication', { tableName }, error as Error);
        setStatus(prev => ({
          ...prev,
          tablesStatus: { ...prev.tablesStatus, [tableName]: 'error' },
        }));
      }
    },
    [syncScopeId, queryClient]
  );

  /**
   * An aborted pass settles as cancelled, not complete: syncing clears, tables
   * leave 'syncing', and lastSyncAt is not stamped (nothing finished).
   */
  const endAbortedPass = useCallback((names: readonly string[]) => {
    logger.info('Sync pass cancelled', 'replication');
    setStatus(prev => ({
      ...prev,
      isSyncing: false,
      tablesStatus: { ...prev.tablesStatus, ...createTablesStatus(names, 'idle') },
    }));
    syncInFlightRef.current = false;
  }, []);

  /**
   * Trigger sync for all tables
   */
  const triggerSync = useCallback(
    async (targets?: UploadSyncTarget[], onlyTables?: readonly string[]) => {
      const passAuthGeneration = authGenerationRef.current;
      if (!isAuthenticated) {
        logger.debug('Skipping sync - not authenticated', 'replication');
        return;
      }

      if (!isOnline) {
        logger.debug('Skipping sync - offline', 'replication');
        return;
      }

      // MYK9-1992: `isAuthenticated` may rest on the saved session while a refresh has failed
      // (a 5xx or transient error online). Nothing can upload without a bound session, so defer
      // quietly: no attempt, no retry-budget or dead-letter hit, until a session exists.
      let hasLiveSession = false;
      try {
        hasLiveSession = !!(await supabase.auth.getSession()).data.session;
      } catch {
        // A throwing read is a deferral too, never a rejected sync.
      }
      if (!hasLiveSession) {
        logger.debug('Deferring sync - session not resolved yet', 'replication');
        syncDeferredForSessionRef.current = true;
        return;
      }

      // State updates are asynchronous, so the startup timer and auth-session
      // effect can both observe isSyncing=false in the same render. The ref flips
      // synchronously before the first await and is the authoritative overlap
      // guard.
      if (syncInFlightRef.current) {
        // A download started before this upload may miss its derived state.
        // Coalesce scopes, then run once more AFTER the in-flight pass finishes.
        for (const target of targets ?? []) queueTarget(pendingUploadTargets.current, target);
        if (!targets && scopedSyncInFlight.current) pendingFullSync.current = true;
        logger.debug('Sync already in progress', 'replication');
        return;
      }

      // MYK9-3338: a read that started after the change already holds it.
      const dueTargets = targets && unreadTargets(targets);
      if (dueTargets?.length === 0) return;

      const selectedTables = dueTargets
        ? dueTargets.map(target => ({
            ...REPLICATED_TABLES.find(table => table.name === target.name)!,
            scope: target.scopeId,
          }))
        : REPLICATED_TABLES.filter(table => !onlyTables || onlyTables.includes(table.name)).map(
            table => ({ ...table, scope: syncScopeId })
          );
      const selectedNames = [...new Set(selectedTables.map(table => table.name))];
      logger.info(targets ? 'Starting scoped ringside sync' : 'Starting full sync', 'replication');
      syncInFlightRef.current = true;
      scopedSyncInFlight.current = targets !== undefined || onlyTables !== undefined;
      // MYK9-1624: one controller per pass. Going offline or unmounting aborts it,
      // which releases the upload and every table read, so a dead connection can
      // never hold isSyncing or syncInFlightRef.
      const controller = new AbortController();
      const { signal } = controller;
      passControllerRef.current = controller;
      setStatus(prev => ({ ...prev, isSyncing: true, error: null }));

      try {
        const passStartedAt = Date.now();
        // MYK9-3883: after an upload (or one that failed part way) the server's figures moved.
        let nothingUploaded = false;
        // Phase 1: Upload pending mutations to Supabase
        try {
          const uploadResults = await mutationManager.uploadPendingMutations({ signal });
          nothingUploaded = uploadResults.length === 0;
          const succeeded = uploadResults.filter(r => r.success).length;
          if (uploadResults.length > 0) {
            logger.info('Phase 1 upload complete', 'replication', {
              succeeded,
              total: uploadResults.length,
            });
          }
        } catch (uploadError) {
          logger.error('Phase 1 upload failed', 'replication', {}, uploadError as Error);
          // Continue to Phase 2 even if upload fails
        }

        // An aborted pass ends here, before the entry-replica refresh (it clears
        // every cached entry, which offline downloads cannot refill).
        if (signal.aborted) {
          endAbortedPass(selectedNames);
          return;
        }
        await ensureAuthenticatedEntryResultReplicaVersion(signal);
        if (signal.aborted) {
          endAbortedPass(selectedNames);
          return;
        }
        // MYK9-3354: a new device waits its random share, then downloads in batches.
        const firstDownload = !targets && !onlyTables && (await isFirstDownload());
        if (firstDownload) await waitBeforeFirstDownload(signal);
        if (signal.aborted) {
          endAbortedPass(selectedNames);
          return;
        }
        // MYK9-3017: one "what changed?" probe; a settled table nothing moved in skips its read.
        const changeProbe = targets
          ? new Map<string, ChangeProbeAnswer>()
          : await probeTableChanges(selectedTables, syncScopeId, signal);

        // Phase 2: parallel download — one failure must not block others.
        passIsReading.current = true;
        setStatus(prev => ({
          ...prev,
          tablesStatus: { ...prev.tablesStatus, ...createTablesStatus(selectedNames, 'syncing') },
        }));

        // MYK9-3015: at most MAX_PARALLEL_TABLE_DOWNLOADS reads per device at once (full and
        // scoped passes alike), started in table order so shows, trials, classes and entries land
        // first. A table that has not started when the pass aborts never starts.
        const download = ({ name, table, scope }: (typeof selectedTables)[number]) =>
          tableDownloadLimiter.run(async () => {
            if (signal.aborted)
              return { name, ok: false, error: 'AbortError', recoveredFromEmptyReplica: false };
            try {
              // Bounded by the pass signal whatever a table does after its download.
              const probe = changeProbe.get(name);
              const options = probe ? { signal, changeProbe: probe } : { signal };
              // A sync that joins a read already running started earlier than we can know.
              const joined =
                name === 'entries' && !!replicatedEntriesTable.whenShowSyncSettles?.(scope);
              const startedAt = performance.now();
              const result = await abortableWait(table.sync(scope, options), signal);
              if (scope && !joined && result.success && !signal.aborted)
                noteScopedRead(name, scope, startedAt);
              // MYK9-2906: a full pass publishes each table the moment its own download lands,
              // so a cold device's screens stop waiting on the slowest unrelated table.
              if (!targets && result.success && !signal.aborted)
                publishTableSynced(name, result.since);
              return {
                name,
                ok: result.success,
                error: result.error,
                recoveredFromEmptyReplica: result.recoveredFromEmptyReplica ?? false,
                shortReplica: isShortOnlyFailure(result),
              };
            } catch (err) {
              if (signal.aborted)
                return { name, ok: false, error: 'AbortError', recoveredFromEmptyReplica: false };
              logger.error('Table sync threw', 'replication', { name }, err as Error);
              return {
                name,
                ok: false,
                error: err instanceof Error ? err.message : String(err),
                recoveredFromEmptyReplica: false,
              };
            }
          });
        const publishOutcome = (result: Awaited<ReturnType<typeof download>>) => {
          if (signal.aborted) return;
          const { tableStatusUpdates } = classifyTableSyncResults([result], isAbortSyncError);
          setStatus(prev => ({
            ...prev,
            tablesStatus: { ...prev.tablesStatus, ...tableStatusUpdates },
          }));
        };
        const syncResults = firstDownload
          ? await runInBatches(selectedTables, download, signal, publishOutcome)
          : await Promise.all(selectedTables.map(download));

        if (signal.aborted) {
          endAbortedPass(selectedNames);
          return;
        }

        if (firstDownload) finishFirstDownload();

        const { tableStatusUpdates, downloadFailures, recoveredTables, abortedTables } =
          classifyTableSyncResults(syncResults, isAbortSyncError);

        for (const name of recoveredTables) {
          warnRecoveredFromEmptyReplica(name);
        }

        for (const { name, error } of abortedTables) {
          logger.debug('Table sync aborted', 'replication', { name, error });
        }

        for (const { name, error } of downloadFailures) {
          logger.warn('Table sync failed', 'replication', { name, error });
        }
        replicaWarmRef.current = nextReplicaWarmth({
          current: replicaWarmRef.current,
          isFullPass: !targets && !onlyTables,
          results: syncResults,
          sameUser: authGenerationRef.current === passAuthGeneration,
        });

        setStatus(prev => ({
          ...prev,
          tablesStatus: { ...prev.tablesStatus, ...tableStatusUpdates },
        }));

        // Surface download-sync failures so the UI doesn't silently show empty
        // lists when data exists in the database but couldn't be fetched
        // (RLS rejection, network blip, auth race). Mirrors the mutation-failure
        // toast added after the 2026-04-16 RLS data-loss incident.
        // MYK9-2748: on a FULL pass only, a table's first failure waits for one follow-up pass.
        // A scoped pass (targets set) toasts every failure at once and touches no history: a full
        // pass cannot retry a show-scoped download, so deferring it could stay silent forever.
        let toastable = downloadFailures;
        if (!targets) {
          const tally = tallyDownloadFailures(
            downloadFailures,
            failedDownloadTablesRef.current,
            selectedNames
          );
          toastable = tally.toastable;
          failedDownloadTablesRef.current = tally.failedTables;
          // This full pass retried every table, so a pending follow-up is moot. A first-time
          // failure gets ONE follow-up shortly, so a real failure toasts within seconds whatever
          // the poll cadence. The follow-up's own failures are not first-time: no loop.
          if (downloadFollowUpTimerRef.current) {
            clearTimeout(downloadFollowUpTimerRef.current);
            downloadFollowUpTimerRef.current = null;
          }
          if (downloadFailures.length > toastable.length) {
            // MYK9-3198: only the tables that just failed for the first time, a little later and at
            // a random moment, so an overloaded database is not hit by every phone's full pass.
            const retryTables = downloadFailures
              .filter(({ name }) => !toastable.some(failure => failure.name === name))
              .map(({ name }) => name);
            downloadFollowUpTimerRef.current = setTimeout(() => {
              downloadFollowUpTimerRef.current = null;
              void triggerSyncRef.current?.(undefined, retryTables);
            }, downloadFollowUpDelayMs());
          }
        }
        // A retry of only some tables judges only those: when none of them failed again it leaves
        // the toast exactly as it is (neither dismissed nor shown again for tables it did not run).
        const quietRetry = !targets && onlyTables !== undefined && toastable.length === 0;
        if (!targets && !quietRetry) {
          if (onlyTables) for (const name of selectedNames) toastedFailuresRef.current.delete(name);
          else toastedFailuresRef.current.clear();
          for (const failure of toastable) toastedFailuresRef.current.set(failure.name, failure);
          toastable = [...toastedFailuresRef.current.values()];
        }
        if (quietRetry) {
          // nothing to change
        } else if (toastable.length > 0) {
          notifications.error(formatDownloadFailureToast(toastable), {
            id: DOWNLOAD_SYNC_FAILURE_TOAST_ID,
          });
        } else {
          toast.dismiss(DOWNLOAD_SYNC_FAILURE_TOAST_ID);
        }

        setStatus(prev => ({
          ...prev,
          isSyncing: false,
          lastSyncAt: new Date(),
          // A targeted pass already downloaded what it was asked for and told its caller;
          // only a full pass re-arms the hydration that follows every full pass (MYK9-3217).
          ...(targets || onlyTables ? {} : { lastFullSyncAt: new Date() }),
        }));
        syncInFlightRef.current = false;

        const succeededTables = selectedTables
          .filter((_, i) => syncResults[i]?.ok)
          .map(({ name, scope }) => ({ name, scope }));
        void invalidatePostSyncQueries(
          queryClient,
          selectedNames,
          succeededTables,
          !targets && onlyTables !== undefined,
          nothingUploaded ? passStartedAt : undefined
        );
        // MYK9-1064: the canonical show-entries query for each show a scoped
        // entries pass downloaded, whatever component or hook asked for it.
        refetchShowEntriesAfterScopedSync(queryClient, succeededTables);
        if (targets && succeededTables.length)
          announceScopedSyncComplete({ tables: succeededTables });

        logger.info(
          targets ? 'Scoped ringside sync complete' : 'Full sync complete',
          'replication'
        );
      } catch (error) {
        if (signal.aborted) {
          endAbortedPass(selectedNames);
          return;
        }
        const errorMessage =
          error instanceof Error ? error.message : 'Saved data could not be updated';
        logger.error('Sync error', 'replication', {}, error as Error);
        setStatus(prev => ({
          ...prev,
          isSyncing: false,
          error: errorMessage,
        }));
        syncInFlightRef.current = false;
      } finally {
        if (passControllerRef.current === controller) passControllerRef.current = null;
        scopedSyncInFlight.current = false;
        passIsReading.current = false;
        if (pendingFullSync.current) {
          pendingFullSync.current = false;
          void triggerSyncRef.current?.();
        } else {
          const pending = [...pendingUploadTargets.current.values()];
          pendingUploadTargets.current.clear();
          if (pending.length) void triggerSyncRef.current?.(pending);
        }
      }
    },
    [isAuthenticated, isOnline, syncScopeId, queryClient, endAbortedPass, publishTableSynced]
  );

  // Going offline (or unmounting) cancels the pass in flight (MYK9-1624).
  useEffect(() => {
    const abortPass = () => passControllerRef.current?.abort();
    if (!isOnline) abortPass();
    window.addEventListener('offline', abortPass);
    return () => {
      window.removeEventListener('offline', abortPass);
    };
  }, [isOnline]);
  useEffect(
    () => () => {
      passControllerRef.current?.abort();
      if (downloadFollowUpTimerRef.current) clearTimeout(downloadFollowUpTimerRef.current);
    },
    []
  );

  // Keep ref in sync so effects always call latest version without re-triggering
  useEffect(() => {
    triggerSyncRef.current = triggerSync;
  });

  useEffect(
    () => () => {
      triggerSyncRef.current = undefined;
    },
    []
  );

  // Trigger sync when session becomes available — covers both "page load while
  // already signed in" (initial sync fires before INITIAL_SESSION is delivered)
  // and "user signs in mid-session".
  useEffect(() => {
    if (autoSync && isAuthenticated && !prevIsAuthenticated.current && isOnline) {
      triggerSyncRef.current?.();
    }
    prevIsAuthenticated.current = isAuthenticated;
  }, [autoSync, isAuthenticated, isOnline]);

  // Initial sync on startup — defer by one tick so render completes first,
  // but don't wait any longer. The 2s delay this replaced was a source of
  // "UI shows empty on cold load" confusion: users navigated around in the
  // gap before IndexedDB got populated.
  useEffect(() => {
    // MYK9-3340: once the device has been offline, the first pass belongs to the reconnect below,
    // which spreads it. Running it here as well would sync every device at once.
    if (!isOnline && syncOnReconnect) hasInitialSynced.current = true;
    if (autoSync && isOnline && !hasInitialSynced.current) {
      const timer = setTimeout(() => {
        // Set here, not above, so a StrictMode remount that cleared the timer can re-arm it.
        hasInitialSynced.current = true;
        logger.info('Starting initial sync', 'replication');
        triggerSyncRef.current?.();
      }, 0);

      return () => clearTimeout(timer);
    }
    return undefined;
  }, [autoSync, isOnline, syncOnReconnect]);

  // An anonymous passcode session that is active and online takes over this
  // device's held ringside scores for its show (MYK9-1205). Runs on auth init
  // (reload) and on reconnect, so a one-shot adoption that failed retries by
  // itself. Idempotent and guarded inside the service; never blocks or throws.
  useEffect(() => {
    if (isAuthenticated && isOnline) void adoptHeldRingsideScoresForLiveClaim();
  }, [isAuthenticated, isOnline]);

  // Sync when coming back online
  useEffect(() => {
    if (syncOnReconnect) {
      if (!isOnline) {
        wasOffline.current = true;
      } else if (wasOffline.current) {
        wasOffline.current = false;
        // MYK9-1301: events may have been missed while offline, so the next pass counts.
        markRealtimeReconnected();
        logger.info('Back online - triggering sync', 'replication');
        // MYK9-3841: the open show too; changes made while offline broadcast to nobody.
        return scheduleReconnectSync(
          () => runPassWithMountedShows(triggerSyncRef),
          () => mutationManager.getPendingCount()
        );
      }
    }
    return undefined;
  }, [isOnline, syncOnReconnect]);

  // Startup: flush pending mutations from previous session (runs once)
  const hasStartedFlush = useRef(false);
  useEffect(() => {
    if (hasStartedFlush.current) return;
    hasStartedFlush.current = true;

    const startupUpload = async () => {
      // Ask the browser to make our IndexedDB durable so queued scores aren't
      // evicted under storage pressure. Best-effort, never blocks.
      void requestPersistentStorage().then(status =>
        logger.info('Persistent storage status', 'replication', { status })
      );
      const pendingCount = await mutationManager.getPendingCount();
      if (pendingCount > 0) {
        logger.info('Startup: flushing pending mutations', 'replication', { pendingCount });
        triggerSyncRef.current?.();
      }
    };
    const startupTimer = setTimeout(startupUpload, 0);
    return () => {
      clearTimeout(startupTimer);
      hasStartedFlush.current = false; // Reset so StrictMode remount can re-trigger
    };
  }, []);

  // Feeds the poll cadence (MYK9-1305); declared before the scheduler so it
  // runs first on mount.
  useEffect(() => {
    markOnline(isOnline);
  }, [isOnline]);

  // Poll, tab-visible and sync-requested wiring; see useSyncPassScheduler.
  useSyncPassScheduler(autoSync, triggerSyncRef);

  // Listen for mutation-queue overflow — the queue hit its hard cap and is now
  // rejecting new writes. This is a data-loss risk (a new score can't be
  // queued), so surface it loudly and prompt an immediate sync rather than
  // letting the rejection fail silently. (audit M4)
  useEffect(() => {
    const handleQueueOverflow = (event: Event) => {
      const detail = (event as CustomEvent<{ count?: number; queueSize?: number }>).detail || {};
      const count = detail.count ?? detail.queueSize;
      logger.error('Mutation queue overflow', 'replication', { count });
      // Persistent (duration: Infinity) like the sync-failure toast — this is a
      // standing data-loss risk the user must act on, not a transient blip.
      toast.error(
        count
          ? `This device is holding ${count} changes that have not been sent. Connect to the internet so they can be sent. New changes may not be saved until then.`
          : 'This device is holding too many changes that have not been sent. Connect to the internet so they can be sent. New changes may not be saved until then.',
        { id: 'replication-queue-overflow', duration: Infinity }
      );
      triggerSyncRef.current?.();
    };
    window.addEventListener('replication:queue-overflow', handleQueueOverflow);
    return () => window.removeEventListener('replication:queue-overflow', handleQueueOverflow);
  }, []);

  // A calm one-time note when many changes are waiting to be sent (MYK9-3164).
  useQueueBacklogNotice();

  // Listen for circuit breaker recovery — show toast and re-sync
  useEffect(() => {
    const handleRecovery = (event: Event) => {
      const { reason } = (event as CustomEvent<{ reason: string }>).detail;
      logger.warn('IndexedDB recovery triggered', 'replication', { reason });
      notifications.info("Getting this device's show data back. This can take a moment.");
      // The circuit breaker reopened the DB; the queued scores are still in it.
      triggerSyncRef.current?.();
    };
    window.addEventListener('replication:recovery', handleRecovery);
    return () => window.removeEventListener('replication:recovery', handleRecovery);
  }, []);

  // Invalidate React Query caches when auto-upload completes
  useEffect(() => {
    const postUploadPass = createPostUploadPass(targets => {
      // A backgrounded device holds it with the broadcasts' passes (useSyncPassScheduler).
      if (document.visibilityState !== 'hidden') return triggerSyncRef.current?.(targets);
      window.dispatchEvent(new CustomEvent('replication:sync-requested', { detail: { targets } }));
      return undefined;
    });
    const handleUploadComplete = (event: Event) => {
      const detail = (event as CustomEvent<UploadCompleteEventDetail>).detail;
      const { tables } = detail;
      logger.info('Auto-upload complete, invalidating queries', 'replication', { tables });
      // A successful upload means the backlog is draining — clear the standing
      // "backlog is full" overflow toast so it doesn't linger over a now-healthy
      // queue. (The overflow handler shows it with this fixed id.)
      toast.dismiss('replication-queue-overflow');
      invalidateEnrichmentForUpload(detail);
      // MYK9-3633: a pass already reading can write the class as it was before a judge pick (the
      // pick moves no server version), and a full pass drops the request below. Run one after it.
      if (invalidatesClassEnrichment(detail) && passIsReading.current) {
        pendingFullSync.current = true;
      }
      // MYK9-3139: a class change made with no connection reached the server; swap the
      // destination preview for the server's rows.
      for (const uploaded of detail.mutations ?? []) {
        if (uploaded.rpcName === MOVE_UP_ENTRY_RPC) {
          void replicatedEntriesTable.settleUploadedMoveUp(uploaded.rowId);
        }
      }
      for (const table of tables) invalidateSyncedTable(queryClient, table);
      invalidateOpenSpotFigures(queryClient, tables);
      const uploadedAt = performance.now();
      void getRingsideUploadSyncTargets(detail, {
        getEntry: id => replicatedEntriesTable.get(id),
        getClass: id => replicatedClassesTable.get(id),
      }).then(targets => {
        if (targets) postUploadPass.schedule(targets, uploadedAt);
        else if (shouldRequestPostUploadSync(tables, REPLICATED_TABLE_NAME_SET, false)) {
          void triggerSyncRef.current?.();
        }
      });
      // MYK9-1930: an uploaded entry INSERT came back from the server with fields only it sets
      // (the entry form it attached). Pull that show's entries, whoever ran the upload.
      void targetsForUploadedEntryInserts(detail, id => replicatedEntriesTable.get(id)).then(
        targets => {
          if (targets.length) void triggerSyncRef.current?.(targets);
        }
      );
    };
    window.addEventListener('replication:upload-complete', handleUploadComplete);
    return () => {
      window.removeEventListener('replication:upload-complete', handleUploadComplete);
      postUploadPass.dispose();
    };
  }, [queryClient]);

  // Surface mutation sync failures so silent RLS rejections, timeouts, and
  // other permanent failures don't end up hidden in the console. Prevents
  // the "UI showed success but the row never persisted" class of data-loss
  // bugs we hit on 2026-04-16 (shows_insert RLS rejecting secretary role).
  // Failed mutations are kept in the failed_mutations IDB store until the
  // user explicitly retries or discards them — never auto-deleted.
  useEffect(() => {
    const trackFailedSyncToast = (toastId: string) => {
      if (!failedSyncToastIdsRef.current.includes(toastId)) {
        failedSyncToastIdsRef.current.push(toastId);
      }
    };
    const clearFailedSyncToast = (toastId: string) => {
      failedSyncToastIdsRef.current = failedSyncToastIdsRef.current.filter(id => id !== toastId);
      toast.dismiss(toastId);
    };
    const handleSyncFailed = (event: Event) => {
      const detail = (event as CustomEvent<SyncFailedEventDetail>).detail;
      logger.error('Replication sync failed', 'replication', {
        count: detail.count,
        mutations: detail.mutations,
      });

      // J1.3 — a ringside SCORE/check-in write rejected because the secretary
      // regenerated passcodes surfaces here (42501, non-retryable). Route it to
      // the revocation UX ("access revoked — re-enter code" + back to sign-in)
      // instead of the generic "check your connection" retry toast — a passcode
      // that no longer exists will never succeed on retry. This makes revocation
      // work even for a device with no push subscription (the heartbeat path).
      if (detail.mutations.some(m => isPasscodeRegeneratedMessage(m.error))) {
        revokeRingsidePasscodeAccess();
        return;
      }

      // MYK9-2011: refused scores live on the Scores not sent list (ScoresNotSentNotice).
      // MYK9-2479: saved desk payments are shown on their entry forms, never offered for Discard.
      const listed = withoutDeskPayments(withoutListedScores(detail));
      if (listed.mutations.length === 0) return;
      for (const failureDetail of splitSyncFailures(listed)) {
        const ids = failureDetail.mutations.map(m => m.id).filter(Boolean);
        const isPermanentScoreAuthorizationFailure =
          hasPermanentScoreAuthorizationFailure(failureDetail);
        const toastId = ids[0]
          ? `sync-failed:${ids[0]}`
          : `sync-failed:${
              isPermanentScoreAuthorizationFailure ? 'authorization' : 'other'
            }:unknown`;
        trackFailedSyncToast(toastId);
        while (failedSyncToastIdsRef.current.length > 3) {
          const oldest = failedSyncToastIdsRef.current.shift();
          if (oldest) toast.dismiss(oldest);
        }
        showFailedWriteNotice({
          detail: failureDetail,
          toastId,
          queue: mutationManager,
          clearToastId: clearFailedSyncToast,
          trackToastId: trackFailedSyncToast,
        });
      }
    };
    window.addEventListener('replication:sync-failed', handleSyncFailed);
    return () => window.removeEventListener('replication:sync-failed', handleSyncFailed);
  }, []);

  // Re-surface persisted sync failures from previous sessions when the user
  // authenticates. A failure toast lost to navigation or reload must not bury
  // the underlying mutations — they stay in the failed_mutations store and
  // re-dispatching fires the existing handleSyncFailed toast for review.
  useEffect(() => {
    if (!isAuthenticated) return;

    const resurface = async () => {
      try {
        const failed = await mutationManager.getFailedMutations();
        if (failed.length === 0) return;
        window.dispatchEvent(
          new CustomEvent('replication:sync-failed', {
            detail: {
              count: failed.length,
              mutations: failed,
              message: `${failed.length} ${failed.length === 1 ? 'change' : 'changes'} could not be sent.`,
            } satisfies SyncFailedEventDetail,
          })
        );
      } catch (err) {
        logger.warn('Failed to re-surface failed mutations', 'replication', { err });
      }
    };

    void resurface();
  }, [isAuthenticated]);

  // Phase 4: surface same-field replication conflicts as persistent toasts.
  // Upholds the §2.5 hard guarantee — no silent data loss on any replicated table.
  // The toast ID deduplicates re-fires from repeated sync cycles on the same row.
  useEffect(() => {
    const handleConflict = (event: Event) => {
      showConflictNotice((event as CustomEvent<ReplicationConflictEventDetail>).detail, {
        tableFor: name =>
          REPLICATED_TABLES.find(t => t.name === name)?.table as
            ReplicatedTable<{ id: string }> | undefined,
        queue: mutationManager,
      });
    };

    window.addEventListener('replication:conflict', handleConflict);
    return () => window.removeEventListener('replication:conflict', handleConflict);
  }, []);

  // Re-surface persisted conflicts from previous sessions when the user
  // authenticates.  A conflict navigated away from before resolving stays
  // syncStatus:'conflict' in IDB — re-dispatching fires the existing
  // handleConflict toast automatically so the resolution prompt reappears.
  useEffect(() => {
    if (!isAuthenticated || !showConflictSurfacingEnabled()) return;

    const resurface = async () => {
      for (const { table } of REPLICATED_TABLES) {
        try {
          const conflicts = await (table as ReplicatedTable<{ id: string }>).getConflictedRows();
          for (const snapshot of conflicts) {
            window.dispatchEvent(new CustomEvent('replication:conflict', { detail: snapshot }));
          }
        } catch (err) {
          logger.warn('Failed to re-surface conflicts for table', 'replication', { err });
        }
      }
    };

    void resurface();
  }, [isAuthenticated]);

  // Expose diagnostic helpers on window for browser console debugging
  useEffect(() => {
    const diag = {
      getPendingCount: () => mutationManager.getPendingCount(),
      uploadNow: () => mutationManager.uploadPendingMutations(),
      triggerSync: () => triggerSyncRef.current?.(),
    };
    (window as unknown as Record<string, unknown>).__replicationDiag = diag;
    return () => {
      delete (window as unknown as Record<string, unknown>).__replicationDiag;
    };
  }, []);

  // Two contexts: `status` changes on every sync-pass transition, the actions
  // only when auth/connectivity/scope change. Action-only consumers skip the churn.
  const actions = useMemo(
    () => ({ triggerSync, syncTable, isReplicaWarm: () => replicaWarmRef.current }),
    [triggerSync, syncTable]
  );

  return (
    <ReplicationSyncStatusContext.Provider value={status}>
      <ReplicationSyncActionsContext.Provider value={actions}>
        {children}
      </ReplicationSyncActionsContext.Provider>
    </ReplicationSyncStatusContext.Provider>
  );
};
