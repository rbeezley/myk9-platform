/**
 * useAtShowScoresheet — data-load + score-submit engine for the at-show live
 * scoresheet (Phase 1h).
 *
 * Mirrors `apps/myk9show/src/pages/scoring/ScoresheetPage.tsx`'s load + submit
 * logic, extracted into a hook so the at-show mobile scoresheet can reuse the
 * SAME engine (replication tables + `useOptimisticScoring` — offline-safe) and
 * the SAME `@myk9/scoring-ui` `LiveScoresheet` (the myK9Q-style stopwatch),
 * while supplying its own at-show navigation chrome.
 *
 * Additive on purpose: this does NOT refactor the secretary `ScoresheetPage`
 * (that page keeps its inline logic). A future cleanup can point both at this
 * hook (plan D1); kept separate here to avoid touching a live surface.
 */

import { useEffect, useRef, useState } from 'react';
import { useOptimisticScoring } from '@/hooks/useOptimisticScoring';
import { ScoreResultRefusedError } from '@/hooks/scoreResultRefusedError';
import { replicatedEntriesTable } from '@/services/replication/ReplicatedEntriesTable';
import { replicatedClassesTable } from '@/services/replication/ReplicatedClassesTable';
import { replicatedDogsTable } from '@/services/replication/ReplicatedDogsTable';
import { replicatedTrialsTable } from '@/services/replication/ReplicatedTrialsTable';
import { logger } from '@/services/LoggingService';
import {
  isClassEnrichmentReady,
  RULES_PENDING_MESSAGE,
} from '@/services/replication/classEnrichmentSettle';
import { syncAtShowData } from './atShowDataAdapter';
import { checkForStaleClass } from './staleClass/checkStaleClass';
import { transitionToCompleted } from '@/utils/checkInTransitions';
import { useScoresheetRingMove } from '@/hooks/useScoresheetRingMove';
import { isHeldEntry } from '@/features/dogs/identity';
import { classScoringRules } from '@/pages/scoring/classScoringRules';
import type { ResolvedClassRules, ScoreData } from '@myk9/scoring-ui';
import type { SavedScoreInput } from './savedScore';
import type { ScoringEntry, ClassInfo } from '@/pages/scoring/types';
import {
  isCurrentFinalPendingEntry,
  recordCompletionIntentIfConfirmed,
} from './atShowClassCompletion';
import {
  toScoringEntry,
  toClassInfo,
  resolveSportTypeForClass,
  toOptimisticScorePayload,
} from '@/pages/scoring/types';
import { resolveLiveScoringBreed } from '@/pages/scoring/liveScoringBreed';
import { isCancelledClassStatus } from './ringsideClassStatusMap';
import { CANCELLED_CLASS_MESSAGE, useIsClassCancelled } from './cancelledClassGuard';

/** Shown while a cold sheet's show sync keeps failing; retried automatically. */
export const NOT_LOADED_YET_MESSAGE =
  'We could not reach myK9Show to load this dog yet. Trying again…';
/**
 * Shown when a score could not be saved on this phone (full storage, entry missing from the
 * cache, no queued write). The queue write is local, so it is never a signal problem; the cause
 * is logged.
 */
export const SCORE_NOT_SAVED_MESSAGE =
  'This score was not saved on this phone. Press Save again. If it happens again, tell the secretary.';
/** Shown when the result itself was refused; saving again would be refused the same way. */
export const SCORE_RESULT_REFUSED_MESSAGE =
  'That result could not be saved. Choose the result again and save.';
/** Shown when the class or dog behind the open sheet cannot be found. */
export const SHEET_NOT_FOUND_MESSAGE =
  'We could not find this dog. Go back to the entry list and pick it again.';
const NOT_LOADED_RETRY_BASE_MS = 2_000;
const NOT_LOADED_RETRY_MAX_MS = 30_000;

export interface UseAtShowScoresheetOptions {
  showId: string | undefined;
  classId: string | undefined;
  entryId: string | undefined;
  /** Called after a score is successfully submitted (at-show nav happens here). */
  onScored: (saved: SavedScoreInput) => void;
}

export interface UseAtShowScoresheetResult {
  entry: ScoringEntry | null;
  classInfo: ClassInfo | null;
  rules: ResolvedClassRules | null;
  /** Sport type string from the trial (preferred over class-name inference). */
  trialSportType: string | undefined;
  trialId: string | undefined;
  trialDate: string | undefined;
  trialNumber: string | undefined;
  trialName: string | undefined;
  isLoading: boolean;
  /**
   * MYK9-1162: the dog was awaiting a registration number when this sheet
   * loaded, so the sheet is locked and the dog is not moved in-ring. Decided by
   * the loader, after it has the class and the entry: a hold that arrives later
   * leaves the sheet working and the server refuses the save.
   */
  awaitingRegistrationNumber: boolean;
  /**
   * MYK9-1847: the class is cancelled. Read live from the replicated class row, so it flips
   * while the sheet is open. The page shows the cancelled message and no save is made.
   */
  classCancelled: boolean;
  error: string | null;
  loadedClassId: string | null;
  loadedEntryId: string | null;
  /** Error-screen Retry: forces a foreground scoped sync before rendering. */
  retry: () => void;
  /** Re-read from the local replica; never waits on the network (MYK9-1106). */
  reload: () => void;
  startRun: () => void;
  submit: (scoreData: ScoreData) => Promise<void>;
  isSyncing: boolean;
  /** Set when a submit failed to durably queue the score; the judge stays on the sheet. */
  submitError: string | null;
  /** Clear the submit error (e.g. when the judge edits and retries). */
  clearSubmitError: () => void;
}

export function useAtShowScoresheet({
  showId,
  classId,
  entryId,
  onScored,
}: UseAtShowScoresheetOptions): UseAtShowScoresheetResult {
  const { submitScoreOptimistically, isSyncing } = useOptimisticScoring();
  const classCancelled = useIsClassCancelled(classId);

  const [entry, setEntry] = useState<ScoringEntry | null>(null);
  const [classInfo, setClassInfo] = useState<ClassInfo | null>(null);
  const [rules, setRules] = useState<ResolvedClassRules | null>(null);
  const [trialSportType, setTrialSportType] = useState<string | undefined>(undefined);
  const [trialId, setTrialId] = useState<string | undefined>(undefined);
  const [trialDate, setTrialDate] = useState<string | undefined>(undefined);
  const [trialNumber, setTrialNumber] = useState<string | undefined>(undefined);
  const [trialName, setTrialName] = useState<string | undefined>(undefined);
  const [isLoading, setIsLoading] = useState(true);
  const [awaitingRegistrationNumber, setAwaitingRegistrationNumber] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadedClassId, setLoadedClassId] = useState<string | null>(null);
  const [loadedEntryId, setLoadedEntryId] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [reloadCount, setReloadCount] = useState(0);
  // Set by the Retry button only; the automatic backoff timer re-runs the load
  // without it, so it reads the cache first (replication may have filled it).
  const manualRetryRequested = useRef(false);
  const notLoadedStreak = useRef(0);
  // Leaving without a saved score puts the dog back (MYK9-1762).
  const ringMove = useScoresheetRingMove(entryId);

  useEffect(() => {
    let cancelled = false;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    // Consume the explicit retry once; advancing to another cached dog must
    // not inherit a previous sheet's foreground refresh requirement.
    const forceRefresh = manualRetryRequested.current;
    manualRetryRequested.current = false;

    // The show sync could not finish (saturated server, venue Wi-Fi): say so and
    // try again on our own, backing off, rather than strand the judge on a
    // terminal error. The Retry button still works at any time.
    function showNotLoadedYet(message: string = NOT_LOADED_YET_MESSAGE) {
      notLoadedStreak.current += 1;
      const delayMs = Math.min(
        NOT_LOADED_RETRY_BASE_MS * 2 ** (notLoadedStreak.current - 1),
        NOT_LOADED_RETRY_MAX_MS
      );
      setError(message);
      setIsLoading(false);
      retryTimer = setTimeout(() => setLoadAttempt(attempt => attempt + 1), delayMs);
    }

    async function loadData() {
      setEntry(null);
      setClassInfo(null);
      setRules(null);
      setTrialSportType(undefined);
      setTrialId(undefined);
      setTrialDate(undefined);
      setTrialNumber(undefined);
      setTrialName(undefined);
      setAwaitingRegistrationNumber(false);
      setLoadedClassId(null);
      setLoadedEntryId(null);

      if (!showId || !classId || !entryId) {
        setError(SHEET_NOT_FOUND_MESSAGE);
        setIsLoading(false);
        return;
      }
      setIsLoading(true);
      setError(null);

      try {
        let [cls, allEntries] = await Promise.all([
          replicatedClassesTable.getClassById(classId),
          replicatedEntriesTable.getEntriesByClass(classId),
        ]);
        if (cancelled) return;
        const cachedTrial = cls?.trialId
          ? await replicatedTrialsTable.getTrialById(cls.trialId)
          : null;
        if (cancelled) return;
        const hasCachedSheet = cls && cachedTrial && allEntries.some(row => row.id === entryId);
        // Whether a show sync this load ran could not finish: a row still missing
        // afterwards is then "not loaded yet", not "not found" (MYK9-1333).
        let syncIncomplete = false;
        if (!hasCachedSheet || forceRefresh) {
          // The route's show is hydrated by the one per-show operation the class
          // list shares: a tap during the list's hydration joins it instead of
          // syncing the show a second time (MYK9-1350). A thrown sync is as
          // unfinished as a failed one; the local read below still decides what
          // the sheet can show.
          try {
            syncIncomplete = !(await syncAtShowData(showId)).success;
          } catch {
            syncIncomplete = true;
          }
          if (cancelled) return;
          [cls, allEntries] = await Promise.all([
            replicatedClassesTable.getClassById(classId),
            replicatedEntriesTable.getEntriesByClass(classId),
          ]);
          if (cancelled) return;
        }
        // MYK9-3000: a class saved before its lookups finished has no trusted time limit or
        // rules. Ask once for its settle, then wait and retry on our own; never score on it.
        if (cls && !isClassEnrichmentReady(cls)) {
          if (cls.trialId) {
            try {
              await replicatedClassesTable.sync(cls.trialId);
            } catch {
              // The wait below retries.
            }
            if (cancelled) return;
            cls = (await replicatedClassesTable.getClassById(classId)) ?? cls;
          }
          if (!isClassEnrichmentReady(cls)) {
            showNotLoadedYet(RULES_PENDING_MESSAGE);
            return;
          }
        }
        if (!cls) {
          if (syncIncomplete) {
            showNotLoadedYet();
            return;
          }
          setError(SHEET_NOT_FOUND_MESSAGE);
          setIsLoading(false);
          return;
        }

        const [derived, trial] = await Promise.all([
          resolveSportTypeForClass(cls.trialId),
          cls.trialId ? replicatedTrialsTable.getTrialById(cls.trialId) : null,
        ]);
        if (cancelled) return;
        if (derived) setTrialSportType(derived);
        if (trial) {
          setTrialId(trial.id);
          setTrialDate(trial.date || trial.trial_date);
          setTrialNumber(trial.trialNumber);
          setTrialName(trial.name);
        }

        const rawEntry = allEntries.find(e => e.id === entryId);
        if (!rawEntry) {
          if (syncIncomplete) {
            showNotLoadedYet();
            return;
          }
          setError('Entry not found');
          setIsLoading(false);
          return;
        }

        // MYK9-1162: decided here, once the class and the entry are confirmed. A
        // held dog's sheet is locked and the dog is not moved in-ring. MYK9-1847: so is a
        // cancelled class's (the page shows the cancelled message instead of a sheet).
        const held = isHeldEntry(rawEntry);
        setAwaitingRegistrationNumber(held);
        if (!held && !isCancelledClassStatus(cls.classStatus)) ringMove.opened(rawEntry.id);

        const dog = rawEntry.dogId ? await replicatedDogsTable.get(rawEntry.dogId) : null;
        if (cancelled) return;

        const scoringEntry = toScoringEntry(rawEntry, dog, 0, null);
        setEntry(scoringEntry);
        // Breed only once confirmed for this class's registry (MYK9-90); the
        // lookup never blocks the sheet and stays blank offline (MYK9-1086).
        void resolveLiveScoringBreed(classId, rawEntry.dogId).then(breed => {
          if (!cancelled && breed) {
            setEntry(prev => (prev?.entryId === scoringEntry.entryId ? { ...prev, breed } : prev));
          }
        });

        setClassInfo(toClassInfo(cls, allEntries.length, cls.judgeName));
        setRules(classScoringRules(cls));
        setLoadedClassId(classId);
        setLoadedEntryId(entryId);
        notLoadedStreak.current = 0;
        if (hasCachedSheet && !forceRefresh && cls.trialId) {
          // INTENT: cached scoring must not wait for venue connectivity. Refresh
          // only this trial and its show's entries without replacing a sheet
          // the judge has started editing. Dirty rows remain protected by sync.
          void Promise.all([
            replicatedClassesTable.sync(cls.trialId),
            replicatedEntriesTable.sync(showId),
          ]).catch(err =>
            logger.warn('Background scoresheet sync failed', 'at-show', { error: err })
          );
        }
      } catch (err) {
        if (cancelled) return;
        logger.error('Failed to load at-show scoresheet data:', 'at-show', {}, err as Error);
        setError(err instanceof Error ? err.message : 'Failed to load data');
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }

    loadData();
    return () => {
      cancelled = true;
      clearTimeout(retryTimer);
    };
  }, [showId, classId, entryId, loadAttempt, reloadCount, ringMove]);

  const submit = async (scoreData: ScoreData): Promise<void> => {
    if (!entry || !classInfo) return;
    // MYK9-1847: a class cancelled while the sheet was open saves nothing.
    if (classCancelled) {
      setSubmitError(CANCELLED_CLASS_MESSAGE);
      throw new Error(CANCELLED_CLASS_MESSAGE);
    }
    // Clear any prior failure before this attempt.
    setSubmitError(null);
    const completionClassId = classInfo.id;
    let wasFinalPendingEntry = false;
    // A failed read here only skips the class-complete prompt; the score still
    // saves, and scoring is never blocked on it. The class can be completed by
    // hand (MYK9-774).
    try {
      wasFinalPendingEntry = await isCurrentFinalPendingEntry(completionClassId, entry.entryId);
    } catch (err) {
      logger.warn('Could not verify class completion before scoring', 'at-show', {}, err as Error);
    }

    let scoreSaved = false;
    await submitScoreOptimistically({
      entryId: entry.entryId,
      classId: classInfo.id,
      armband: entry.armband,
      className: classInfo.name,
      scoreData: toOptimisticScorePayload(scoreData),
      onSuccess: () => {
        scoreSaved = true;
      },
      onError: err => {
        // Durable-queue failure: the score is NOT saved. Keep the judge on the
        // sheet with a visible error rather than navigating away.
        logger.error('At-show score submission failed:', 'at-show', {}, err as Error);
        setSubmitError(
          err instanceof ScoreResultRefusedError
            ? SCORE_RESULT_REFUSED_MESSAGE
            : SCORE_NOT_SAVED_MESSAGE
        );
      },
    });

    if (!scoreSaved) {
      // Signal failure to the scoresheet guard so it can clear its duplicate-
      // submit latch and allow an immediate retry on the same dog.
      throw new Error('Score was not saved; please retry.');
    }

    try {
      await recordCompletionIntentIfConfirmed(completionClassId, wasFinalPendingEntry);
    } catch (err) {
      logger.warn('Could not verify class completion after scoring', 'at-show', {}, err as Error);
    }
    ringMove.scored();
    transitionToCompleted(entry.entryId);
    // MYK9-1514: ask about a class left behind at another level; never blocks the judge.
    if (showId) void checkForStaleClass(showId, completionClassId);
    onScored({
      entryId: entry.entryId,
      armband: entry.armband,
      callName: entry.callName,
      scoreData,
    });
  };

  return {
    entry,
    classInfo,
    rules,
    trialSportType,
    trialId,
    trialDate,
    trialNumber,
    trialName,
    isLoading,
    awaitingRegistrationNumber,
    classCancelled,
    error,
    loadedClassId,
    loadedEntryId,
    retry: () => {
      manualRetryRequested.current = true;
      setLoadAttempt(attempt => attempt + 1);
    },
    reload: () => setReloadCount(count => count + 1),
    startRun: ringMove.start,
    submit,
    isSyncing,
    submitError,
    clearSubmitError: () => setSubmitError(null),
  };
}
