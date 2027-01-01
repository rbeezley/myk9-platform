import { useState, useEffect, useMemo, useRef } from 'react';
import { loadDeskTimeRule } from './loadDeskTimeRule';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertCircle } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Breadcrumb } from '@/components/common/Breadcrumb';
import { ScoresheetLoadingSkeleton } from '@/components/scoring/ScoringLoadingSkeletons';
import { useScoringBreadcrumb } from './useScoringBreadcrumb';
import { replicatedClassesTable } from '@/services/replication/ReplicatedClassesTable';
import { replicatedEntriesTable } from '@/services/replication/ReplicatedEntriesTable';
import { replicatedTrialsTable } from '@/services/replication/ReplicatedTrialsTable';
import { replicatedShowsTable } from '@/services/replication/ReplicatedShowsTable';
import {
  hasClassesReplicaSynced,
  requireClassEntriesWhole,
  whenClassShowSyncSettles,
} from './paperScoresheetReadiness';
import { getClassHydrating } from '@/services/replication/hydrateClassScope';
import { ShowEntriesNotSyncedError } from '@/services/database/entries/requireShowEntriesSynced';
import {
  REFRESH_FAILED_MESSAGE,
  loadPlacedEntries,
  refreshEntriesAfterSave,
} from './paperScoresheetReload';
import { type ScoresheetSportType } from '@myk9/scoring-ui';
import { useAuthContext } from '@/hooks/useAuthContext';
import { useOptionalReplicationSync } from '@/hooks/useOptionalReplicationSync';
import { mapSportType, resolveSportTypeForClass, toRegistryKey } from './types';
import { usePaperScoring } from './hooks/usePaperScoring';
import { SessionToolbar } from './components/SessionToolbar';
import { SplitPanelView } from './components/SplitPanelView';
import { SequentialView } from './components/SequentialView';
import { ViewModeToggle } from './components/ViewModeToggle';
import { PaperScoresheetBackButton } from './components/PaperScoresheetBackButton';
import { sortByExhibitorOrder } from './paper-scoring-types';
import { cn } from '@/lib/utils';
import type { ScoringEntry } from './types';
import type { DeskTimeRule, PaperResult, PaperScoringMode } from './paper-scoring-types';
import { useShowManageGate } from '@/pages/ShowDetailsPage.viewer';
import { getClassBackHref, nextUnscoredAfter } from './paperScoresheetHelpers';
import { useSaveError } from './hooks/useSaveError';
import { useDeskMaxTimeGate } from './useDeskMaxTimeGate';
import { usePaperLiveSync } from './hooks/usePaperLiveSync';
import { usePaperDrafts } from './hooks/usePaperDrafts';
import { useUnsentEntries } from './hooks/useUnsentEntries';
import { UnsentScoresNote } from './components/UnsentScoresNote';
import { SaveErrorBanner } from './components/SaveErrorBanner';

export function PaperScoresheetPage() {
  const { classId } = useParams<{ classId: string }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuthContext();
  const breadcrumb = useScoringBreadcrumb(classId);
  const canManageShow = useShowManageGate(breadcrumb.clubId);
  const requestedEntryId = searchParams.get('entryId');
  const requestedMode = searchParams.get('mode');
  const appliedRequestRef = useRef<string | null>(null);

  const [entries, setEntries] = useState<ScoringEntry[]>([]);
  const [className, setClassName] = useState<string | null>(null);
  // Whether the class has one search area, as the server reads `num_areas` (MYK9-2111).
  const [isOneArea, setIsOneArea] = useState(false);
  // What a Qualified's time must meet (MYK9-3716): see loadDeskTimeRule.
  const [timeRule, setTimeRule] = useState<DeskTimeRule | undefined>(undefined);
  // Registry of the class, for registry-specific scoring help (the DQ trigger rule).
  const [sportKey, setSportKey] = useState<ScoresheetSportType | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // A failed background reload keeps the last list and unsaved entry, with this note.
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const retryLoad = () => setLoadAttempt(attempt => attempt + 1);
  // Counts successful class loads. A save-and-next whose refresh failed records the dog
  // it left and this count; the next successful load completes the advance (MYK9-774).
  const [freshLoads, setFreshLoads] = useState(0);
  const pendingAdvanceRef = useRef<{ from: string; afterLoad: number } | null>(null);
  // The current load effect's quiet reload, for signals outside the replicas.
  const quietReloadRef = useRef<(() => void) | null>(null);
  // This class's show, from its replica load, which follows a late trial (MYK9-3833).
  const [loadedShow, setLoadedShow] = useState<{ classId: string; showId: string }>();
  const showId = loadedShow && loadedShow.classId === classId ? loadedShow.showId : undefined;
  const classesSyncStatus = useOptionalReplicationSync()?.status.tablesStatus.classes;

  useEffect(() => {
    // A retry or a replica change can overlap an earlier load; only the latest
    // may write (MYK9-774).
    let disposed = false;
    let latest = 0;
    // The cold sync writes rows (notifying) BEFORE it records the scope as synced, and a
    // reload then would overrule the page's own load: replay the change after it instead.
    let refreshing = false;
    let changedWhileRefreshing = false;
    // A class not yet on a cold device: its arrival is a replica change, so the
    // reload it starts gets the one bounded show sync the page's own load
    // could not give it (MYK9-1130).
    let awaitingClass = false;
    // `refresh`: the page's own load (mount, Try again) shows the skeleton and
    // may sync a cold show; a reload on a replica change does neither.
    async function load(refresh: boolean) {
      if (!classId) return;
      const run = ++latest;
      const cancelled = () => disposed || run !== latest;
      let syncing = refresh;
      if (refresh) {
        refreshing = true;
        setIsLoading(true);
        setError(null);
        setRefreshFailed(false);
      }
      // Only the page's own load and Try again may replace a scoresheet with an error
      // (MYK9-1130). An error screen has nothing to protect, so a newer answer replaces it.
      const fail = (message: string) => {
        if (refresh) setError(message);
        else {
          setError(current => (current === null ? null : message));
          setRefreshFailed(true);
        }
      };
      let trialId: string | undefined;
      try {
        // MYK9-2933: a completed show's class is fetched by id when it is not on the device.
        const { cls, hydration } = await getClassHydrating(classId);
        if (cancelled()) return;
        if (!cls) {
          // Absent from a classes replica that never synced is "not loaded
          // yet"; only a synced replica can say "not found" (MYK9-1130).
          if (hydration === 'unavailable' || !(await hasClassesReplicaSynced())) {
            awaitingClass = true;
            throw new ShowEntriesNotSyncedError();
          }
          if (!cancelled()) fail('Class not found');
          return;
        }
        trialId = cls.trialId;
        // The server's one-area test (MYK9-2111), on the raw class column.
        setIsOneArea((cls.areaCount ?? 1) <= 1);
        if (awaitingClass && !syncing) {
          // Hold change reloads like the page's own load, so the sync's own
          // row writes replay after it instead of overruling it.
          syncing = true;
          refreshing = true;
        }
        // An empty read is only "no dogs" once the show's entries have synced
        // here; before that it is "not loaded yet" (MYK9-1130). The arrival
        // allowance is spent only once the show can be named.
        await requireClassEntriesWhole(
          cls.trialId,
          {
            refresh: () => {
              const allowed = refresh || awaitingClass;
              awaitingClass = false;
              return allowed;
            },
          },
          id => {
            if (!cancelled()) setLoadedShow({ classId: classId!, showId: id });
          }
        );
        const scoringEntries = await loadPlacedEntries(classId);
        if (cancelled()) return;
        setError(null);
        setRefreshFailed(false);
        setEntries(scoringEntries);
        setFreshLoads(count => count + 1);
        setClassName(cls.name);
        const derivedSport = await resolveSportTypeForClass(cls.trialId);
        if (cancelled()) return;
        if (derivedSport) {
          const { organization, sportType } = mapSportType(derivedSport);
          setSportKey(toRegistryKey(organization, sportType));
        }
        const rule = await loadDeskTimeRule(cls);
        if (cancelled()) return;
        setTimeRule(rule);
      } catch (err) {
        if (cancelled()) return;
        fail(err instanceof Error ? err.message : 'Failed to load');
        if (err instanceof ShowEntriesNotSyncedError) recheckWhenSyncSettles(trialId);
      } finally {
        if (!cancelled()) setIsLoading(false);
        if (syncing) {
          refreshing = false;
          if (changedWhileRefreshing && !disposed) onReplicaChange();
        }
      }
    }
    // A sync that outlived the bounded wait records the scope as synced
    // without notifying; recheck when it settles. Starts no sync.
    function recheckWhenSyncSettles(trialId: string | undefined) {
      void whenClassShowSyncSettles(trialId)
        .then(settled => {
          if (settled && !disposed) onReplicaChange();
        })
        .catch(() => undefined);
    }
    function onReplicaChange() {
      changedWhileRefreshing = refreshing;
      if (!refreshing) void load(false);
    }
    // Subscribed before the first read, so rows a sync writes while it runs
    // still reload the list: entries arriving after mount appear by themselves.
    // Trials too: a class whose trial has not synced yet cannot name its show,
    // and the trial landing is what lets readiness pass. Classes too: on a
    // cold device the class itself lands after mount (MYK9-1130).
    // Shows too: Nationals, on the show, decides the ranking (MYK9-3751).
    const unsubscribes = [
      replicatedClassesTable,
      replicatedEntriesTable,
      replicatedTrialsTable,
      replicatedShowsTable,
    ].map(table => table.subscribe(onReplicaChange, { emitCurrent: false }));
    quietReloadRef.current = onReplicaChange;
    void load(true);
    return () => {
      disposed = true;
      quietReloadRef.current = null;
      unsubscribes.forEach(unsubscribe => unsubscribe());
    };
  }, [classId, loadAttempt]);

  // Recording a completed classes sync notifies no replica listener, so a class
  // the synced replica lacks would stay "not finished loading". The provider
  // reporting the classes table settled rechecks once (MYK9-1130).
  useEffect(() => {
    if (classesSyncStatus === 'success') quietReloadRef.current?.();
  }, [classesSyncStatus]);

  // MYK9-2700: a judge-set class with no max time asks for it before the first score.
  const maxTimeGate = useDeskMaxTimeGate(classId, breadcrumb.showId, !isLoading && !error);

  usePaperLiveSync(showId);
  const { listed, heldIds, draftIds, store: drafts } = usePaperDrafts(classId, entries);
  const { unsent, unsentIds, hasRefused } = useUnsentEntries(listed);

  const userId = user?.id ?? 'anonymous';
  const scoring = usePaperScoring(listed, userId, { isOneArea, timeRule });
  const scoringMode = scoring.mode;
  const setScoringMode = scoring.setMode;
  const sortedEntries = useMemo(() => sortByExhibitorOrder(listed), [listed]);
  // The one dog on screen: the card in card mode, the open panel's dog in list
  // mode. Every save and clear writes to exactly this dog (MYK9-1130).
  const onScreenEntryId = scoring.onScreenEntryId;
  const sequentialIndex = Math.max(
    0,
    sortedEntries.findIndex(entry => entry.entryId === onScreenEntryId)
  );

  useEffect(() => {
    if (requestedMode !== 'split' && requestedMode !== 'sequential') return;
    if (scoringMode === requestedMode) return;
    setScoringMode(requestedMode);
  }, [requestedMode, scoringMode, setScoringMode]);

  useEffect(() => {
    if (!requestedEntryId || appliedRequestRef.current === requestedEntryId) return;
    if (!entries.some(entry => entry.entryId === requestedEntryId)) return;
    appliedRequestRef.current = requestedEntryId;
    // Arriving late, it does not take over a form with something typed (MYK9-3833).
    if (onScreenEntryId !== requestedEntryId && drafts.get(onScreenEntryId ?? '')) return;
    scoring.selectEntry(requestedEntryId);
  }, [drafts, entries, onScreenEntryId, requestedEntryId, scoring]);

  useEffect(() => {
    const pending = pendingAdvanceRef.current;
    if (!pending || freshLoads <= pending.afterLoad) return;
    pendingAdvanceRef.current = null;
    scoring.selectEntry(nextUnscoredAfter(entries, pending.from) ?? pending.from);
  }, [entries, freshLoads, scoring]);

  // After a landed save: a list that cannot refresh pauses scoring rather than
  // letting the judge act on stale rows (MYK9-774).
  const reloadEntries = async (): Promise<ScoringEntry[] | null> => {
    if (!classId) return entries;
    const fresh = await refreshEntriesAfterSave(classId);
    if (fresh) setEntries(fresh);
    else setError(REFRESH_FAILED_MESSAGE);
    return fresh;
  };

  // Cancel reopens from the reloaded list.
  const { saveError, tryWrite, dismiss, closeForm } = useSaveError(listed, () =>
    quietReloadRef.current?.()
  );

  const trySave = async (
    entryId: string,
    result: PaperResult,
    timeDigits: string,
    faults: number,
    reason?: string
  ) => {
    let stayedPulled = false;
    const saved = await tryWrite(entryId, 'Score not saved', async () => {
      ({ stayedPulled } = await scoring.saveEntry(entryId, result, timeDigits, faults, reason));
    });
    if (!saved) return false;
    const entry = listed.find(e => e.entryId === entryId);
    toast.success(
      stayedPulled && entry
        ? `Saved. ${entry.armband} ${entry.callName} is still pulled, so it gets no ribbon.`
        : 'Saved'
    );
    return true;
  };

  const handleSave = async (
    result: PaperResult,
    timeDigits: string,
    faults: number,
    reason?: string
  ) => {
    const entryId = onScreenEntryId;
    if (!entryId) return false;
    if (!(await trySave(entryId, result, timeDigits, faults, reason))) return false;
    await reloadEntries();
    return true;
  };

  const handleSaveAndNext = async (
    result: PaperResult,
    timeDigits: string,
    faults: number,
    reason?: string
  ) => {
    const currentEntryId = onScreenEntryId;
    if (!currentEntryId) return false;
    if (!(await trySave(currentEntryId, result, timeDigits, faults, reason))) return false;
    const fresh = await reloadEntries();
    if (!fresh) {
      pendingAdvanceRef.current = { from: currentEntryId, afterLoad: freshLoads };
      return true;
    }
    // With no dog left to score, the saved dog stays on screen.
    scoring.selectEntry(nextUnscoredAfter(fresh, currentEntryId) ?? currentEntryId);
    return true;
  };

  const handleClearResult = async (): Promise<boolean> => {
    const entryId = onScreenEntryId;
    if (!entryId) return false;
    // A failed clear still reloads, so the list shows the score that stayed.
    const cleared = await tryWrite(entryId, 'Result not cleared', () =>
      scoring.clearEntry(entryId)
    );
    await reloadEntries();
    return cleared;
  };

  const handleModeChange = (mode: PaperScoringMode) => {
    scoring.setMode(mode);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('mode', mode);
    setSearchParams(nextParams, { replace: true });
  };

  if (isLoading) {
    return <ScoresheetLoadingSkeleton label="Loading paper scoresheet" />;
  }

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center h-96 gap-4">
        <AlertCircle className="h-12 w-12 text-destructive" />
        <p className="text-destructive">{error}</p>
        <div className="flex gap-2">
          <Button variant="outline" onClick={retryLoad}>
            Try again
          </Button>
          <Button variant="outline" onClick={() => navigate(-1)}>
            Go Back
          </Button>
        </div>
      </div>
    );
  }

  const scoredCount = entries.filter(e => e.isScored).length;
  const classDetailsHref = getClassBackHref({ ...breadcrumb, canManageShow });

  return (
    <div className="flex flex-col h-full">
      {!breadcrumb.isLoading && (
        <div className="px-4 pt-4">
          <Breadcrumb
            items={[
              ...(breadcrumb.showName
                ? [{ label: breadcrumb.showName, href: `/shows/${breadcrumb.showId}` }]
                : []),
              ...(breadcrumb.trialLabel
                ? [{ label: breadcrumb.trialLabel, href: `/shows/${breadcrumb.showId}` }]
                : []),
              { label: className ?? 'Class', isCurrentPage: true },
            ]}
          />
        </div>
      )}

      <div className="flex items-center justify-between px-4 py-3 border-b">
        <div>
          <h1 className="text-xl font-bold">{className ?? 'Score Entry'}</h1>
          <p className="text-sm text-muted-foreground">
            {scoredCount} of {entries.length} scored
          </p>
        </div>
        <div className="flex items-center gap-2">
          <PaperScoresheetBackButton
            returnTo={searchParams.get('returnTo')}
            showId={breadcrumb.showId}
            classDetailsHref={classDetailsHref}
          />
          <ViewModeToggle mode={scoring.mode} onChange={handleModeChange} />
        </div>
      </div>

      <SessionToolbar settings={scoring.sessionSettings} onChange={scoring.setSessionSettings} />

      <SaveErrorBanner message={saveError} onDismiss={dismiss} />

      <UnsentScoresNote showId={showId} unsent={unsent} hasRefused={hasRefused} />

      {refreshFailed && (
        <p role="status" className="px-4 pt-2 text-sm text-muted-foreground">
          Couldn’t refresh the run list. Showing the last copy.
        </p>
      )}

      <div
        className={cn(
          'flex-1 overflow-hidden p-4',
          scoring.mode === 'sequential' && 'overflow-y-auto'
        )}
      >
        {maxTimeGate.blocking ? (
          <div role="status" className="flex flex-col items-center gap-3 py-12 text-center">
            <p className="font-medium">Max time required before scoring.</p>
            {maxTimeGate.lookupFailed && (
              <p className="text-sm text-destructive">
                Couldn&apos;t check how this class is timed. Try again.
              </p>
            )}
            {maxTimeGate.lookupPending && (
              <p className="text-sm text-muted-foreground">
                Waiting for this show&apos;s details to reach this device. Set max time opens as
                soon as they arrive.
              </p>
            )}
            <Button onClick={maxTimeGate.reopen}>Set max time</Button>
          </div>
        ) : listed.length === 0 ? (
          <p className="py-12 text-center text-muted-foreground">
            No dogs are on this class’s run list.
          </p>
        ) : scoring.mode === 'split' ? (
          <SplitPanelView
            entries={listed}
            heldIds={heldIds}
            unsentIds={unsentIds}
            draftIds={draftIds}
            drafts={drafts}
            settings={scoring.sessionSettings}
            selectedEntryId={onScreenEntryId}
            onSelectEntry={scoring.selectEntry}
            onSave={handleSave}
            onSaveAndNext={handleSaveAndNext}
            onClearResult={handleClearResult}
            onFormOpen={scoring.openScore}
            onFormClose={closeForm}
            isSaving={scoring.isSaving}
            timeRule={timeRule}
            sportType={sportKey}
          />
        ) : (
          <SequentialView
            entries={listed}
            heldIds={heldIds}
            drafts={drafts}
            currentIndex={sequentialIndex}
            settings={scoring.sessionSettings}
            onNavigate={index => {
              if (sortedEntries[index]) scoring.selectEntry(sortedEntries[index].entryId);
            }}
            onSave={handleSave}
            onSaveAndNext={handleSaveAndNext}
            onClearResult={handleClearResult}
            onFormOpen={scoring.openScore}
            onFormClose={closeForm}
            isSaving={scoring.isSaving}
            timeRule={timeRule}
            sportType={sportKey}
          />
        )}
      </div>
      {maxTimeGate.dialog}
    </div>
  );
}

export default PaperScoresheetPage;
