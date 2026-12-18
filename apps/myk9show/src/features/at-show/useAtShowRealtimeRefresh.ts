import { useEffect, useRef } from 'react';
import {
  subscribeToShowChanges,
  type ShowChangeSignal,
} from '@/features/show-live-sync/showChangeSignal';
import { showLiveSyncEnabled } from '@/features/show-live-sync/useShowLiveSync';
import {
  SCOPED_SYNC_COMPLETE_EVENT,
  type ScopedSyncCompleteDetail,
} from '@/providers/scopedSyncComplete';
import { features } from '@/config/features';
import { replicatedArmbandsTable, replicatedTrialsTable } from '@/services/replication';
import { syncAtShowChangeSignals } from './atShowDataAdapter';

const DEBOUNCE_MS = 1500;
/** No scoped pass finished this long after a signal: download directly, as before. */
const PROVIDER_FALLBACK_MS = 15_000;
const PROVIDER_SETTLE_DEBOUNCE_MS = 300;

/**
 * Realtime refresh for the at-show entry lists (user decision 2026-06-11:
 * exhibitors expect myK9Q-parity live updates, not pull-to-refresh).
 *
 * Subscribes to the shared show-scoped Broadcast signal and nudges the page's `refresh(true)`
 * (forceSync → replication pull → re-render) behind a debounce so a scoring
 * burst coalesces into one sync. Also refreshes immediately when the app
 * returns to the foreground — the common ringside tab-switch case.
 *
 * MYK9-3204: every at-show route also mounts the show's live sync (ShowPresenceProvider →
 * useShowLiveSync), which already downloads the changed tables through the provider's spaced
 * scoped pass. With it on, this hook downloads nothing for a signal: it waits for that pass to
 * finish, then re-reads the local replica (plus one armband sync after an entries change,
 * which the scoped pass does not cover). If no pass finishes in time it downloads directly, so a
 * missed pass never leaves the list stale. Foreground and forced refreshes are unchanged.
 *
 * Offline-safe: the channel is silently idle without a connection;
 * pull-to-refresh remains the manual fallback.
 */
export function useAtShowRealtimeRefresh(
  showId: string | undefined,
  classIds: readonly string[],
  refresh: (forceSync?: boolean) => Promise<void>,
  synchronize: (
    showId: string,
    signals: readonly ShowChangeSignal[]
  ) => Promise<void> = syncAtShowChangeSignals,
  providerSyncs: boolean = showLiveSyncEnabled()
): void {
  // Latest-ref pattern: the channel subscribes once per show, not per render.
  const refreshRef = useRef(refresh);
  useEffect(() => {
    refreshRef.current = refresh;
  });
  const synchronizeRef = useRef(synchronize);
  useEffect(() => {
    synchronizeRef.current = synchronize;
  });
  const classScopeKey = [...classIds].sort().join(':');

  useEffect(() => {
    if (!showId) return;

    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    let inFlight = false;
    let pendingWhileInFlight = false;
    let pendingFullRefresh = false;
    let pendingSignals: ShowChangeSignal[] = [];
    const watchedClassIds = new Set(classScopeKey ? classScopeKey.split(':') : []);

    const runRefresh = async () => {
      if (inFlight) {
        pendingWhileInFlight = true;
        return;
      }
      const signals = pendingSignals;
      pendingSignals = [];
      const forceFullSync = pendingFullRefresh;
      pendingFullRefresh = false;
      if (!forceFullSync && signals.length === 0) return;
      inFlight = true;
      try {
        if (forceFullSync) {
          await refreshRef.current(true);
        } else {
          try {
            await synchronizeRef.current(showId, signals);
          } finally {
            await refreshRef.current(false);
          }
        }
      } catch {
        /* non-fatal — next event or pull-to-refresh recovers */
      } finally {
        inFlight = false;
        if (pendingWhileInFlight || pendingFullRefresh || pendingSignals.length > 0) {
          pendingWhileInFlight = false;
          void runRefresh();
        }
      }
    };

    // Provider mode (MYK9-3204): the provider's scoped pass downloads; this re-reads local state.
    // Only a scoped entries or classes change is answered that way. A reconcile envelope (a class
    // deleted or moved: the local row must be removed) and every other table keep the direct path.
    const pendingTables = new Set<'entries' | 'classes'>();
    let providerSignals: ShowChangeSignal[] = [];
    let needArmbands = false;
    let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
    let settleTimer: ReturnType<typeof setTimeout> | null = null;
    let settling = false;
    let settleAgain = false;
    let disposed = false;

    const settle = async () => {
      if (settling) {
        settleAgain = true;
        return;
      }
      settling = true;
      try {
        do {
          settleAgain = false;
          if (needArmbands) {
            needArmbands = false;
            try {
              await replicatedArmbandsTable.sync();
            } catch {
              /* the local read below still runs */
            }
          }
          await refreshRef.current(false);
        } while (settleAgain && !disposed);
      } catch {
        /* non-fatal — next event or pull-to-refresh recovers */
      } finally {
        settling = false;
      }
    };

    const clearProviderWait = () => {
      pendingTables.clear();
      providerSignals = [];
      if (fallbackTimer) clearTimeout(fallbackTimer);
      fallbackTimer = null;
    };

    const tripFallback = () => {
      fallbackTimer = null;
      if (pendingTables.size === 0) return;
      pendingSignals.push(...providerSignals);
      pendingTables.clear();
      providerSignals = [];
      void runRefresh();
    };

    const showOwnsTrial = async (trialId: string | undefined): Promise<boolean> => {
      if (!trialId) return false;
      try {
        const trials = await replicatedTrialsTable.getTrialsByShow(showId);
        return trials.some(trial => trial.id === trialId);
      } catch {
        return true;
      }
    };

    const onProviderPass = async (event: Event) => {
      if (pendingTables.size === 0) return;
      const detail = (event as CustomEvent<ScopedSyncCompleteDetail>).detail;
      const tables = detail?.tables ?? [];
      let answered = false;
      if (detail?.full) {
        answered = true;
        pendingTables.clear();
      } else {
        for (const table of tables) {
          if (table.name === 'entries' && table.scope === showId && pendingTables.delete('entries'))
            answered = true;
          else if (
            table.name === 'classes' &&
            pendingTables.has('classes') &&
            (await showOwnsTrial(table.scope))
          ) {
            pendingTables.delete('classes');
            answered = true;
          }
        }
      }
      if (disposed || !answered) return;
      if (pendingTables.size === 0) {
        providerSignals = [];
        if (fallbackTimer) clearTimeout(fallbackTimer);
        fallbackTimer = null;
      }
      if (settleTimer) clearTimeout(settleTimer);
      settleTimer = setTimeout(() => void settle(), PROVIDER_SETTLE_DEBOUNCE_MS);
    };
    const onProviderPassEvent = (event: Event) => void onProviderPass(event);
    if (providerSyncs) window.addEventListener(SCOPED_SYNC_COMPLETE_EVENT, onProviderPassEvent);

    const answeredByProvider = (signal: ShowChangeSignal) =>
      providerSyncs &&
      features.replicationScopedNudges &&
      !signal.id &&
      (signal.table === 'entries' || signal.table === 'classes');

    const nudgeViaProvider = (signal: ShowChangeSignal) => {
      providerSignals.push(signal);
      pendingTables.add(signal.table as 'entries' | 'classes');
      if (signal.table === 'entries') needArmbands = true;
      fallbackTimer ??= setTimeout(tripFallback, PROVIDER_FALLBACK_MS);
    };

    const nudge = (signal: ShowChangeSignal) => {
      if (
        signal.classIds &&
        signal.classIds.length > 0 &&
        watchedClassIds.size > 0 &&
        !signal.classIds.some(classId => watchedClassIds.has(classId))
      ) {
        return;
      }
      if (answeredByProvider(signal)) {
        nudgeViaProvider(signal);
        return;
      }
      pendingSignals.push(signal);
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => void runRefresh(), DEBOUNCE_MS);
    };

    const unsubscribe = subscribeToShowChanges(showId, nudge);

    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      pendingFullRefresh = true;
      // The forced refresh downloads everything, so a pending provider wait is answered.
      clearProviderWait();
      void runRefresh();
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener(SCOPED_SYNC_COMPLETE_EVENT, onProviderPassEvent);
      if (debounceTimer) clearTimeout(debounceTimer);
      if (fallbackTimer) clearTimeout(fallbackTimer);
      if (settleTimer) clearTimeout(settleTimer);
      unsubscribe();
    };
  }, [classScopeKey, showId, providerSyncs]);
}
