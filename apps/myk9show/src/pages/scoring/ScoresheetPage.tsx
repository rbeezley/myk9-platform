/**
 * ScoresheetPage
 *
 * Router component that dispatches to the appropriate LiveScoresheet
 * based on the organization and sport type. Uses the getScoresheetComponent
 * registry to resolve the correct component at runtime.
 */

import { resolveLiveScoringBreed } from './liveScoringBreed';
import { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { hydrateClassScope } from '@/services/replication/hydrateClassScope';
import { Loader2, AlertCircle, ArrowLeft, WifiOff } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { ScoresheetLeaveGuard } from '@/components/navigation/ScoresheetLeaveGuard';
import { useScoresheetDirty } from '@/components/navigation/useScoresheetDirty';
import { useSelfNavigation } from '@/components/panels/edit/useSelfNavigation';
import { ScoresheetLoadingSkeleton } from '@/components/scoring/ScoringLoadingSkeletons';
import { useOptimisticScoring } from '@/hooks/useOptimisticScoring';
import { replicatedEntriesTable } from '@/services/replication/ReplicatedEntriesTable';
import { replicatedClassesTable } from '@/services/replication/ReplicatedClassesTable';
import { replicatedDogsTable } from '@/services/replication/ReplicatedDogsTable';
import { replicatedTrialsTable } from '@/services/replication/ReplicatedTrialsTable';

import { logger } from '@/services/LoggingService';
import { transitionToCompleted } from '@/utils/checkInTransitions';
import { useScoresheetRingMove } from '@/hooks/useScoresheetRingMove';
import { getScoresheetComponent } from '@myk9/scoring-ui';
import { RegisteredScoresheetActionBar } from '@/components/scoring/RegisteredScoresheetActionBar';
import { classScoringRules } from './classScoringRules';
import { MissingTrialTypeNotice } from './MissingTrialTypeNotice';
import type { ResolvedClassRules, ScoreData } from '@myk9/scoring-ui';

// Ensure all live scoresheets are registered (import triggers self-registration)
import '@myk9/scoring-ui';

import type { ScoringEntry, ClassInfo } from './types';
import {
  toScoringEntry,
  toClassInfo,
  resolveSportTypeForClass,
  MISSING_TRIAL_TYPE_SPORT_TYPE,
  mapSportType,
  detectScoresheetType,
  toRegistryKey,
  toScoresheetEntry,
  toScoresheetClassInfo,
  toOptimisticScorePayload,
} from './types';
import { Breadcrumb } from '@/components/common/Breadcrumb';
import { useScoringBreadcrumb } from './useScoringBreadcrumb';
import { MaxTimeNotSetNotice } from '@/features/at-show/MaxTimeNotSetNotice';
import { HeldEntryNotice } from '@/features/at-show/HeldEntryNotice';
import { isHeldEntry } from '@/features/dogs/identity';
import {
  isClassEnrichmentReady,
  RULES_PENDING_MESSAGE,
} from '@/services/replication/classEnrichmentSettle';

/**
 * Main scoresheet page - routes to correct scoresheet component
 */
export function ScoresheetPage() {
  const { classId, entryId } = useParams<{ classId: string; entryId: string }>();
  const navigate = useNavigate();
  const breadcrumb = useScoringBreadcrumb(classId);

  const {
    submitScoreOptimistically,
    isSyncing,
    hasError: hasSyncError,
    submitError,
    clearSubmitError,
  } = useOptimisticScoring();

  const { sheetDirty, dirtyRef, onDirtyChange: setSheetDirty } = useScoresheetDirty();
  const { selfNavigationRef, runSelfNavigation } = useSelfNavigation();
  const [entry, setEntry] = useState<ScoringEntry | null>(null);
  const [classInfo, setClassInfo] = useState<ClassInfo | null>(null);
  const [rules, setRules] = useState<ResolvedClassRules | null>(null);
  const [trialSportType, setTrialSportType] = useState<string | undefined>(undefined);
  const [trialId, setTrialId] = useState<string | undefined>(undefined);
  const [trialDate, setTrialDate] = useState<string | undefined>(undefined);
  const [trialNumber, setTrialNumber] = useState<string | undefined>(undefined);
  const [trialName, setTrialName] = useState<string | undefined>(undefined);
  const [isLoading, setIsLoading] = useState(true);
  // MYK9-1162: held when the sheet loaded (the same rule as ringside), so no
  // paper score is keyed for a dog awaiting its registration number.
  const [awaitingRegistrationNumber, setAwaitingRegistrationNumber] = useState(false);
  const [reloadCount, setReloadCount] = useState(0);
  const pendingRetries = useRef(0);
  const [error, setError] = useState<string | null>(null);
  // Leaving without a saved score puts the dog back (MYK9-1762).
  const ringMove = useScoresheetRingMove(entryId);

  useEffect(() => {
    async function loadData() {
      if (!classId || !entryId) {
        setError('Missing class or entry ID');
        return;
      }

      setIsLoading(true);
      setError(null);

      try {
        // Load class and entry count in parallel
        let [cls, allEntries] = await Promise.all([
          replicatedClassesTable.getClassById(classId),
          replicatedEntriesTable.getEntriesByClass(classId),
        ]);

        if (!cls) {
          // MYK9-2933: a completed show's classes are not on a device that never opened it.
          const hydration = await hydrateClassScope(classId);
          if (hydration === 'found') {
            [cls, allEntries] = await Promise.all([
              replicatedClassesTable.getClassById(classId),
              replicatedEntriesTable.getEntriesByClass(classId),
            ]);
          }
          if (!cls) {
            setError(
              hydration === 'unavailable'
                ? 'This class has not loaded on this device yet. Check the connection and try again.'
                : 'Class not found'
            );
            return;
          }
        }

        // MYK9-3000: never score on a class whose rules are still being looked up.
        if (!isClassEnrichmentReady(cls)) {
          setError(RULES_PENDING_MESSAGE);
          // Ask once for the settle, then look again on our own; bounded, never a loop.
          if (pendingRetries.current < 5) {
            pendingRetries.current += 1;
            void (cls.trialId ? replicatedClassesTable.sync(cls.trialId) : Promise.resolve())
              .catch(() => undefined)
              .then(() => setTimeout(() => setReloadCount(count => count + 1), 1500));
          }
          return;
        }

        // Load trial info for header display and sport type derivation
        const [derived, trial] = await Promise.all([
          resolveSportTypeForClass(cls.trialId),
          cls.trialId ? replicatedTrialsTable.getTrialById(cls.trialId) : null,
        ]);
        if (derived) {
          setTrialSportType(derived);
        }
        if (trial) {
          setTrialId(trial.id);
          setTrialDate(trial.date || trial.trial_date);
          setTrialNumber(trial.trialNumber);
          setTrialName(trial.name);
        }

        // Find target entry from the list
        const rawEntry = allEntries.find(e => e.id === entryId);
        if (!rawEntry) {
          setError('Entry not found');
          return;
        }

        const held = isHeldEntry(rawEntry);
        setAwaitingRegistrationNumber(held);
        if (!held) ringMove.opened(rawEntry.id);

        // Load only the needed dog
        const dog = rawEntry.dogId ? await replicatedDogsTable.get(rawEntry.dogId) : null;

        const scoringEntry = toScoringEntry(rawEntry, dog, 0, null);

        setEntry(scoringEntry);
        // Breed only once confirmed for this class's registry (MYK9-90); the
        // lookup never blocks the sheet and stays blank offline (MYK9-1086).
        void resolveLiveScoringBreed(classId, rawEntry.dogId).then(breed => {
          if (breed) {
            setEntry(prev => (prev?.entryId === scoringEntry.entryId ? { ...prev, breed } : prev));
          }
        });
        setClassInfo(toClassInfo(cls, allEntries.length, cls.judgeName));
        setRules(classScoringRules(cls));
      } catch (err) {
        logger.error('Failed to load scoresheet data:', 'pages', {}, err as Error);
        setError(err instanceof Error ? err.message : 'Failed to load data');
      } finally {
        setIsLoading(false);
      }
    }

    loadData();
  }, [classId, entryId, reloadCount, ringMove]);

  // Submit handler — passes full ScoreData through to optimistic scoring
  const handleSubmit = async (scoreData: ScoreData) => {
    if (!entry || !classInfo) return;

    let scoreSaved = false;
    await submitScoreOptimistically({
      entryId: entry.entryId,
      classId: classInfo.id,
      armband: entry.armband,
      className: classInfo.name,
      scoreData: toOptimisticScorePayload(scoreData),
      onSuccess: () => {
        scoreSaved = true;
        // Auto-set check-in status to completed after scoring
        ringMove.scored();
        transitionToCompleted(entry.entryId);

        // Navigate back to entry list. The score is saved, so leaving loses
        // nothing: skip the discard prompt.
        runSelfNavigation(() => navigate(`/scoring/classes/${classId}/entries`));
      },
      onError: err => {
        logger.error('Score submission failed:', 'pages', {}, err as Error);
      },
    });

    if (!scoreSaved) {
      // Reject so the scoresheet's duplicate-submit guard clears and Save works
      // again on the same dog. The "Score not saved" banner and the entered
      // score stay on the page (MYK9-1836).
      throw new Error('Score was not saved; please retry.');
    }
  };

  const handleBack = () => {
    navigate(`/scoring/classes/${classId}/entries`);
  };

  if (isLoading) {
    return <ScoresheetLoadingSkeleton label="Loading scoresheet" />;
  }

  if (error || !entry || !classInfo || !rules) {
    return (
      <div className="flex flex-col items-center justify-center h-96 gap-4">
        <AlertCircle className="h-12 w-12 text-destructive" />
        <p className="text-lg font-medium text-destructive">
          {error || 'Failed to load scoresheet'}
        </p>
        <Button variant="outline" onClick={handleBack}>
          <ArrowLeft className="h-4 w-4 mr-2" />
          Back to Entry List
        </Button>
      </div>
    );
  }

  if (awaitingRegistrationNumber) {
    return (
      <HeldEntryNotice
        onBack={handleBack}
        submit={handleSubmit}
        submitError={submitError?.message ?? null}
        onDismissError={clearSubmitError}
        onCheckAgain={() => setReloadCount(count => count + 1)}
      />
    );
  }

  // Resolve sport type from trial (preferred) or class name (fallback)
  const { organization, sportType } = trialSportType
    ? mapSportType(trialSportType)
    : detectScoresheetType(classInfo);

  // Use registry to resolve scoresheet component
  const registryKey = toRegistryKey(organization, sportType);
  const LiveScoresheet = registryKey ? getScoresheetComponent(registryKey, 'live') : null;

  if (!LiveScoresheet) {
    return (
      <div className="container max-w-2xl mx-auto px-4 py-6">
        {!breadcrumb.isLoading && (
          <Breadcrumb
            className="mb-4"
            items={[
              ...(breadcrumb.showName
                ? [{ label: breadcrumb.showName, href: `/shows/${breadcrumb.showId}` }]
                : []),
              ...(breadcrumb.trialLabel
                ? [{ label: breadcrumb.trialLabel, href: `/shows/${breadcrumb.showId}` }]
                : []),
              {
                label: classInfo?.name || 'Class',
                href: `/scoring/classes/${classId}/entries`,
              },
            ]}
          />
        )}
        <div className="mb-6">
          <h1 className="text-2xl font-bold">Scoresheet</h1>
          <p className="text-muted-foreground">
            {organization} {sportType} - Not yet implemented
          </p>
        </div>
        <div className="rounded-xl border bg-card p-6 text-center">
          <AlertCircle className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
          <p className="text-lg font-medium mb-2">Scoresheet Not Available</p>
          {trialSportType === MISSING_TRIAL_TYPE_SPORT_TYPE ? (
            <MissingTrialTypeNotice trialId={trialId} showId={breadcrumb.showId} />
          ) : (
            <p className="text-muted-foreground">
              The scoresheet for {organization} {sportType} is not yet implemented.
            </p>
          )}
        </div>
      </div>
    );
  }

  return (
    <>
      {!breadcrumb.isLoading && (
        <div className="container max-w-2xl mx-auto px-4 pt-4">
          <Breadcrumb
            items={[
              ...(breadcrumb.showName
                ? [{ label: breadcrumb.showName, href: `/shows/${breadcrumb.showId}` }]
                : []),
              ...(breadcrumb.trialLabel
                ? [{ label: breadcrumb.trialLabel, href: `/shows/${breadcrumb.showId}` }]
                : []),
              {
                label: classInfo?.name || 'Class',
                href: `/scoring/classes/${classId}/entries`,
              },
            ]}
          />
        </div>
      )}
      {submitError && (
        // Fail-closed durable-queue failure — the score was NOT saved. Blocking
        // and alarm-toned, distinct from the calm "offline, saved locally"
        // indicator below; the judge stays on the sheet to retry.
        <div
          role="alert"
          aria-live="assertive"
          className="fixed top-0 left-0 right-0 [html.has-docked-panel_&]:right-[var(--docked-panel-width)] z-50 flex items-center justify-center gap-2 bg-destructive px-4 py-2 text-center text-sm font-medium text-destructive-foreground"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>Score not saved: {submitError.message}</span>
          <button type="button" onClick={clearSubmitError} className="ml-2 underline">
            Dismiss
          </button>
        </div>
      )}
      {(isSyncing || hasSyncError) && (
        <div className="fixed top-0 left-0 right-0 [html.has-docked-panel_&]:right-[var(--docked-panel-width)] z-50 px-4 py-2 text-center text-sm">
          {isSyncing && (
            <div className="inline-flex items-center gap-2 px-3 py-1.5 bg-amber-100 text-amber-800 rounded-full">
              <Loader2 className="h-4 w-4 animate-spin" />
              Sending score...
            </div>
          )}
          {hasSyncError && !isSyncing && (
            <div className="inline-flex items-center gap-2 px-3 py-1.5 bg-orange-100 text-orange-800 rounded-full">
              <WifiOff className="h-4 w-4" />
              Offline - score saved locally
            </div>
          )}
        </div>
      )}
      <MaxTimeNotSetNotice maxTimeSeconds={rules.maxTimeSeconds} registryKey={registryKey} />
      <ScoresheetLeaveGuard
        isDirty={sheetDirty}
        dirtyRef={dirtyRef}
        selfNavigationRef={selfNavigationRef}
      />
      <RegisteredScoresheetActionBar>
        <LiveScoresheet
          entry={toScoresheetEntry(entry, classInfo)}
          classInfo={toScoresheetClassInfo(classInfo, trialDate, trialNumber, trialName)}
          rules={rules}
          onSubmit={handleSubmit}
          onRunStart={ringMove.start}
          onBack={handleBack}
          onDirtyChange={setSheetDirty}
        />
      </RegisteredScoresheetActionBar>
    </>
  );
}

export default ScoresheetPage;
