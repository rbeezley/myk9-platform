import { useEffect, useRef } from 'react';
import {
  subscribeToShowChanges,
  type ShowChangeSignal,
} from '@/features/show-live-sync/showChangeSignal';
import {
  SHOW_NUDGE_EXHIBITOR_MAX_JITTER_MS,
  SHOW_NUDGE_MIN_GAP_MS,
} from '@/features/show-live-sync/showNudgeGate';
import { showLiveSyncEnabled } from '@/features/show-live-sync/useShowLiveSync';
import {
  SCOPED_SYNC_COMPLETE_EVENT,
  type ScopedSyncCompleteDetail,
} from '@/providers/scopedSyncComplete';
import { features } from '@/config/features';
import { replicatedArmbandsTable, replicatedClassesTable } from '@/services/replication';
import { syncAtShowChangeSignals } from './atShowDataAdapter';
import { lacksAnArmband } from './lacksAnArmband';

const DEBOUNCE_MS = 1500;
/** Room for the scoped download itself, after the nudge gate has held it as long as it can. */
const PROVIDER_SYNC_HEADROOM_MS = 10_000;
/**
 * No scoped pass finished this long after a signal: download directly, as before. Derived from the
 * nudge gate's longest hold (gap plus the widest exhibitor spread, MYK9-3265), so a phone the gate
 * is still spacing never trips this on top of its own pass.
 */
export const PROVIDER_FALLBACK_MS =
  SHOW_NUDGE_MIN_GAP_MS + SHOW_NUDGE_EXHIBITOR_MAX_JITTER_MS + PROVIDER_SYNC_HEADROOM_MS;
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
 * finish, then re-reads the local replica. The scoped pass does not cover armbands, so one
 * armband sync follows an entries change only while an entry on screen has no armband
 * (MYK9-3338): a score never changes one. If no pass finishes in time it downloads directly, so a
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
          // A forced refresh downloads, but removes no row: a reconcile signal still has to run.
          const reconciles = signals.filter(signal => signal.id);
          if (reconciles.length > 0)
            await synchronizeRef.current(showId, reconciles).catch(() => undefined);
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
    // A wait is keyed by what a pass must download to answer it: `entries` (one pass per show) or
    // `classes:<trialId>`. Each wait owns its signals and its own fallback timer. A reconcile
    // envelope (a class deleted or moved: the local row must be removed), a class this device
    // cannot place in a trial, and every other table keep the direct path.
    const waits = new Map<
      string,
      { signals: ShowChangeSignal[]; timer: ReturnType<typeof setTimeout> }
    >();
    let needArmbands = false;
    let settleTimer: ReturnType<typeof setTimeout> | null = null;
    let settling = false;
    let settleAgain = false;
    let disposed = false;
    let generation = 0;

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
              if (await lacksAnArmband(showId, watchedClassIds))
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

    const dropWait = (key: string) => {
      const wait = waits.get(key);
      if (wait) clearTimeout(wait.timer);
      waits.delete(key);
    };

    const clearProviderWaits = () => {
      generation += 1;
      for (const key of [...waits.keys()]) dropWait(key);
      needArmbands = false;
      if (settleTimer) clearTimeout(settleTimer);
      settleTimer = null;
    };

    const tripFallback = (key: string) => {
      const wait = waits.get(key);
      if (!wait) return;
      // MYK9-3338: a hidden tab downloads nothing; becoming visible refreshes everything.
      if (document.visibilityState === 'hidden') return dropWait(key);
      pendingSignals.push(...wait.signals);
      dropWait(key);
      void runRefresh();
    };

    const addWait = (key: string, signal: ShowChangeSignal) => {
      const wait = waits.get(key);
      if (wait) {
        wait.signals.push(signal);
        return;
      }
      waits.set(key, {
        signals: [signal],
        timer: setTimeout(() => tripFallback(key), PROVIDER_FALLBACK_MS),
      });
    };

    const onProviderPass = (event: Event) => {
      if (waits.size === 0) return;
      const tables = (event as CustomEvent<ScopedSyncCompleteDetail>).detail?.tables ?? [];
      let answered = false;
      for (const table of tables) {
        const key =
          table.name === 'entries' && table.scope === showId
            ? 'entries'
            : table.name === 'classes' && table.scope
              ? `classes:${table.scope}`
              : null;
        if (key && waits.has(key)) {
          dropWait(key);
          if (key === 'entries') needArmbands = true;
          answered = true;
        }
      }
      if (!answered) return;
      if (settleTimer) clearTimeout(settleTimer);
      settleTimer = setTimeout(() => void settle(), PROVIDER_SETTLE_DEBOUNCE_MS);
    };
    if (providerSyncs) window.addEventListener(SCOPED_SYNC_COMPLETE_EVENT, onProviderPass);

    const legacyNudge = (signal: ShowChangeSignal) => {
      pendingSignals.push(signal);
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => void runRefresh(), DEBOUNCE_MS);
    };

    const trialsOfClasses = async (classIds: readonly string[]): Promise<string[] | null> => {
      const trialIds = new Set<string>();
      for (const classId of classIds) {
        const cls = await replicatedClassesTable.getClassById(classId);
        const trialId = cls?.trialId ?? cls?.trial_id;
        if (!trialId) return null;
        trialIds.add(trialId);
      }
      return [...trialIds];
    };

    const nudgeViaProvider = async (signal: ShowChangeSignal) => {
      const mine = generation;
      if (signal.table === 'entries') {
        addWait('entries', signal);
        return;
      }
      let trialIds: string[] | null = null;
      try {
        trialIds = signal.classIds?.length ? await trialsOfClasses(signal.classIds) : null;
      } catch {
        trialIds = null;
      }
      if (disposed || mine !== generation) return;
      if (!trialIds?.length) {
        legacyNudge(signal);
        return;
      }
      for (const trialId of trialIds) addWait(`classes:${trialId}`, signal);
    };

    const answeredByProvider = (signal: ShowChangeSignal) =>
      providerSyncs &&
      features.replicationScopedNudges &&
      !signal.id &&
      (signal.table === 'entries' || signal.table === 'classes');

    const nudge = (signal: ShowChangeSignal) => {
      // MYK9-3338: hidden, nothing runs. Becoming visible refreshes everything, but only a
      // reconcile signal can remove a deleted or moved class, so that one is kept for then.
      if (document.visibilityState === 'hidden') {
        if (signal.id) pendingSignals.push(signal);
        return;
      }
      if (
        signal.classIds &&
        signal.classIds.length > 0 &&
        watchedClassIds.size > 0 &&
        !signal.classIds.some(classId => watchedClassIds.has(classId))
      ) {
        return;
      }
      if (answeredByProvider(signal)) {
        void nudgeViaProvider(signal);
        return;
      }
      legacyNudge(signal);
    };

    const unsubscribe = subscribeToShowChanges(showId, nudge);

    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      pendingFullRefresh = true;
      // The forced refresh downloads everything, so a pending provider wait is answered.
      clearProviderWaits();
      void runRefresh();
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener(SCOPED_SYNC_COMPLETE_EVENT, onProviderPass);
      clearProviderWaits();
      if (debounceTimer) clearTimeout(debounceTimer);
      unsubscribe();
    };
  }, [classScopeKey, showId, providerSyncs]);
}
