import { useState, useCallback, useMemo, useRef } from 'react';
import { replicatedEntriesTable } from '@/services/replication/ReplicatedEntriesTable';
import {
  SCORE_DETAIL_CLEAR_FIELDS,
  scoreResetCheckInFields,
  scoreSaveCheckInFields,
} from '@/services/replication/scoreResetFields';
import type { ReplicatedEntry } from '@/services/replication/ReplicatedEntriesTable';
import { paperSaveDetail } from '../paperScoreDetail';
import { isOnClassRunList } from '@/features/_shared/entryAccounting';
import {
  LeftClassError,
  PulledSinceOpenError,
  ScoreChangedError,
  pullLevel,
  scoreStamp,
} from '../scoreStamp';
import type { ScoringEntry } from '../types';
import {
  digitsToSeconds,
  modeStorageKey,
  DEFAULT_SESSION_SETTINGS,
  sortByExhibitorOrder,
  type DeskTimeRule,
} from '../paper-scoring-types';
import { mapQualificationToResultStatus } from '@/utils/scoringMappings';
import type { PaperResult, PaperScoringMode, SessionSettings } from '../paper-scoring-types';

function readModeFromStorage(userId: string): PaperScoringMode {
  try {
    const stored = localStorage.getItem(modeStorageKey(userId));
    if (stored === 'split' || stored === 'sequential') return stored;
  } catch {
    // localStorage unavailable (private mode): open in the list view
  }
  return 'split';
}

function writeModeToStorage(userId: string, mode: PaperScoringMode) {
  try {
    localStorage.setItem(modeStorageKey(userId), mode);
  } catch {
    // ignore
  }
}

/**
 * The dog the person asked for: an entry id; `null` for nothing (the split
 * panel closed); `undefined` for the class's first scorable dog.
 */
type RequestedEntry = string | null | undefined;

/** The dog a class opens on: the first unscored, else the first, in exhibitor order. */
export function firstScorableEntryId(sorted: readonly ScoringEntry[]): string | null {
  return (sorted.find(entry => !entry.isScored) ?? sorted[0])?.entryId ?? null;
}

/**
 * The one dog on screen (MYK9-1130), which every save and clear writes to.
 * The requested dog while it is listed; when it leaves the class, the first
 * scorable dog. Nothing only when the class is empty, or when the split
 * panel was closed; card mode always shows a dog when there is one.
 */
export function resolveOnScreenEntryId(
  sorted: readonly ScoringEntry[],
  requested: RequestedEntry,
  mode: PaperScoringMode
): string | null {
  if (typeof requested === 'string' && sorted.some(entry => entry.entryId === requested)) {
    return requested;
  }
  if (requested === null && mode === 'split') return null;
  return firstScorableEntryId(sorted);
}

export interface SaveOutcome {
  /** The dog was pulled, and the save left it pulled (MYK9-3786). */
  stayedPulled: boolean;
}

export interface PaperScoringOptions {
  /** The class has one search area: `(num_areas ?? 1) <= 1`, as the server reads it. */
  isOneArea?: boolean;
  timeRule?: DeskTimeRule | undefined;
}

export function usePaperScoring(
  entries: ScoringEntry[],
  userId: string,
  { isOneArea = false, timeRule }: PaperScoringOptions = {}
) {
  const [requestedEntryId, setRequestedEntryId] = useState<RequestedEntry>(undefined);
  const [sessionSettings, setSessionSettingsState] =
    useState<SessionSettings>(DEFAULT_SESSION_SETTINGS);
  const [mode, setModeState] = useState<PaperScoringMode>(() => readModeFromStorage(userId));
  const [isSaving, setIsSaving] = useState(false);

  const sortedEntries = useMemo(() => sortByExhibitorOrder(entries), [entries]);
  const onScreenEntryId = resolveOnScreenEntryId(sortedEntries, requestedEntryId, mode);
  // The dog on screen stays on screen while it is listed (MYK9-1130): once a
  // fallback (opening, or the requested dog leaving) puts a dog up, it becomes
  // the requested one, so an earlier-running dog that syncs in later cannot
  // take its place and discard the unsaved entry. Only navigation or that dog
  // leaving moves the screen. Adjusted during render, React's pattern for state
  // derived from the previous render; it settles in one pass because the next
  // resolve returns the same id. An empty class keeps the request as it is.
  if (onScreenEntryId !== null && onScreenEntryId !== requestedEntryId) {
    setRequestedEntryId(onScreenEntryId);
  }

  // The stored score each dog's open form loaded (MYK9-3761), and how pulled it showed the
  // dog (MYK9-3786).
  const openedScores = useRef(new Map<string, string>());
  const openedPulls = useRef(new Map<string, number>());
  const openScore = useCallback((entryId: string, stamp: string | undefined, pulled = 0) => {
    if (stamp === undefined) openedScores.current.delete(entryId);
    else openedScores.current.set(entryId, stamp);
    openedPulls.current.set(entryId, pulled);
  }, []);

  /**
   * Writes a score only over the one the form opened: compared on the row the write is based
   * on, so a score that arrived meanwhile is never replaced.
   */
  const writeScore = useCallback(
    async (
      entryId: string,
      build: (current: ReplicatedEntry) => Partial<ReplicatedEntry>,
      { refuseNewPull = false } = {}
    ) => {
      const opened = openedScores.current.get(entryId);
      let written: string | undefined;
      await replicatedEntriesTable.updateEntryWith(
        entryId,
        current => {
          const updates = build(current);
          written = scoreStamp({ ...current, ...updates });
          return updates;
        },
        stored => {
          if (opened === undefined) return;
          if (!stored || scoreStamp(stored) !== opened) throw new ScoreChangedError();
          const pulledNow = pullLevel(
            stored.checkInStatus ?? stored.check_in_status,
            stored.entryStatus ?? stored.entry_status
          );
          if (refuseNewPull && pulledNow > (openedPulls.current.get(entryId) ?? 0)) {
            throw new PulledSinceOpenError();
          }
          if (refuseNewPull && !isOnClassRunList(stored)) throw new LeftClassError();
        }
      );
      // The form stays open on what it just wrote.
      if (written !== undefined) openedScores.current.set(entryId, written);
    },
    []
  );

  const selectEntry = useCallback((entryId: string | null) => {
    setRequestedEntryId(entryId);
  }, []);

  /** Returns entryId of the next unscored entry in run order, or null if all scored. */
  const nextUnscored = useCallback((): string | null => {
    const next = sortByExhibitorOrder(entries).find(e => !e.isScored);
    return next?.entryId ?? null;
  }, [entries]);

  const performSave = useCallback(
    async (
      entryId: string,
      result: PaperResult,
      timeDigits: string,
      faults: number,
      reason?: string
    ): Promise<SaveOutcome> => {
      const seconds = digitsToSeconds(timeDigits);
      const statusValue = mapQualificationToResultStatus(result);
      const resultReason =
        result === 'NQ' || result === 'EX' || result === 'DQ' ? reason?.trim() || null : null;
      const completedAt = new Date().toISOString();
      setIsSaving(true);
      let stayedPulled = false;
      try {
        await writeScore(
          entryId,
          current => {
            const checkIn = scoreSaveCheckInFields(current);
            stayedPulled = !checkIn.check_in_status;
            return {
              // First, so the paper's own fields below win.
              ...paperSaveDetail(current, {
                result,
                totalSeconds: seconds,
                isOneArea,
                areaLimits: timeRule?.areaLimitSeconds,
              }),
              result_status: statusValue,
              resultStatus: statusValue,
              disqualification_reason: resultReason,
              search_time_seconds: seconds,
              searchTimeSeconds: seconds,
              total_faults: faults,
              totalFaults: faults,
              is_scored: true,
              isScored: true,
              scoring_completed_at: completedAt,
              scoringCompletedAt: completedAt,
              ...checkIn,
            };
          },
          { refuseNewPull: true }
        );
        return { stayedPulled };
      } finally {
        setIsSaving(false);
      }
    },
    [isOneArea, timeRule, writeScore]
  );

  const saveEntry = useCallback(
    async (
      entryId: string,
      result: PaperResult,
      timeDigits: string,
      faults: number,
      reason?: string
    ) => {
      const outcome = await performSave(entryId, result, timeDigits, faults, reason);
      // The saved dog stays on screen, showing its result.
      setRequestedEntryId(entryId);
      return outcome;
    },
    [performSave]
  );

  const clearEntry = useCallback(
    async (entryId: string) => {
      setIsSaving(true);
      try {
        await writeScore(entryId, current => ({
          result_status: 'pending',
          resultStatus: 'pending',
          is_scored: false,
          isScored: false,
          search_time_seconds: 0,
          searchTimeSeconds: 0,
          total_faults: 0,
          totalFaults: 0,
          finalPlacement: null,
          scoringCompletedAt: null,
          scoring_completed_at: null,
          disqualification_reason: null,
          ...SCORE_DETAIL_CLEAR_FIELDS,
          ...scoreResetCheckInFields(current),
        }));
        // The cleared dog stays on screen.
        setRequestedEntryId(entryId);
      } finally {
        setIsSaving(false);
      }
    },
    [writeScore]
  );

  const setSessionSettings = useCallback((patch: Partial<SessionSettings>) => {
    setSessionSettingsState(prev => ({ ...prev, ...patch }));
  }, []);

  const setMode = useCallback(
    (newMode: PaperScoringMode) => {
      setModeState(newMode);
      writeModeToStorage(userId, newMode);
    },
    [userId]
  );

  return {
    onScreenEntryId,
    sessionSettings,
    mode,
    isSaving,
    selectEntry,
    openScore,
    nextUnscored,
    saveEntry,
    clearEntry,
    setSessionSettings,
    setMode,
  };
}
