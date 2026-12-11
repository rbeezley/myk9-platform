/**
 * useScoresheetScoring Hook
 *
 * Core scoring state management for all scoresheet types.
 * Pure form state — no routing, data fetching, or persistence.
 *
 * Used by the live scoresheets shared across judge and secretary workflows.
 */

import { useState, useCallback, useMemo, useRef } from 'react';

import {
  formatDuration,
  formatSecondsAsMSSCC,
  isUnresolvedDuration,
  parseDuration,
} from '@myk9/core';
import {
  qualifiedFaultProblem,
  qualifiedTimeProblems,
  type FaultLimit,
} from '../utils/qualifiedCheck';
import { maxTimeForArea } from '../utils/buildResolvedClassRules';
import type { AreaScore, ScoreData, ExtendedResult, ResolvedClassRules } from '../types';
import { clearRunTimers } from '../utils/runTimerStorage';

export interface ScoresheetScoringConfig {
  rules: ResolvedClassRules;
  areaNames?: string[];
  existingScore?: ScoreData;
  /** The entry id: a successful save retires the timers kept for it (MYK9-2007). */
  timerKey?: string;
  /**
   * False for sports that never score found / correct per area (UKC Nosework,
   * MYK9-1086): the save then carries no find counts and no FOUND/CORRECT
   * words, instead of recording every dog as "NOT FOUND INCORRECT".
   */
  recordFinds?: boolean;
  /**
   * Scent-work sheets (MYK9-2004): a Qualified needs a time above zero and at or
   * under the limit in every area, and no more faults than `faultLimit`. Absent,
   * a Qualified saves as before (Obedience, Rally, Fast CAT).
   */
  qualifiedRules?:
    | {
        faultLimit?: FaultLimit | undefined;
        /**
         * Nationals: only four area times are stored (MYK9-2006), so a reopened
         * score may have an area the saved score never had a time for. That area
         * may stay blank; every time that is there is still checked. A fresh score
         * stays strict. Until MYK9-2068 stores every area.
         */
        keepUnstoredAreaBlank?: boolean | undefined;
      }
    | undefined;
  /** UKC and ASCA (MYK9-2008): an Excused saves only with a reason the judge chose. */
  excusedReasonRequired?: boolean;
}

export interface ValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

export interface ScoresheetScoringReturn {
  areas: AreaScore[];
  qualifying: ExtendedResult | '';
  setQualifying: (value: ExtendedResult | '') => void;
  nonQualifyingReason: string;
  /**
   * Max-time expiry: auto-sets NQ "Max Time" unless the judge already chose a
   * DQ, EX or ABS, or an NQ with a reason, which an expiry must never overwrite. Safe to call from a
   * timer callback that captured an older `scoring` (it reads a ref).
   */
  applyMaxTimeNQ: () => void;
  /** A DQ with no reason: the result cannot be saved until the judge states one. */
  disqualifyReasonMissing: boolean;
  /** An Excused with no reason where the sheet requires one (UKC, ASCA). */
  excusedReasonMissing: boolean;
  setNonQualifyingReason: (value: string) => void;
  faultCount: number;
  setFaultCount: (value: number) => void;
  isSubmitting: boolean;
  submitError: string | null;
  handleAreaUpdate: (
    index: number,
    field: keyof AreaScore,
    value: AreaScore[keyof AreaScore]
  ) => void;
  calculateTotalTime: () => string;
  handleSubmit: (
    onSubmit: (data: ScoreData) => void | Promise<void>,
    extra?: Partial<ScoreData>
  ) => Promise<void>;
  buildScoreData: (extra?: Partial<ScoreData>) => ScoreData;
  validate: () => ValidationResult;
  /**
   * Saved area times beyond the sheet's current areas (a flexible class changed from
   * 2 areas to 1 after the dog ran). They are carried through a correction, never
   * validated against the current areas' limits, and shown on the read-back.
   */
  carriedAreas: { areaName: string; time: string }[];
  /** The total that is saved: this sheet's areas plus the carried ones. */
  totalWithCarried: () => string;
  /** `areas` plus the carried ones: what the read-back lists. */
  readBackAreas: { areaName: string; time: string }[];
  /** Per area, why a Qualified cannot be saved yet; all null unless Q is chosen. */
  qualifiedTimeProblems: (string | null)[];
  /** Why a Qualified is over the fault limit; null unless Q is chosen and over. */
  qualifiedFaultProblem: string | null;
  /**
   * The "Use max time" action for an area: sets its time to the class limit in one
   * tap. Undefined when the class has no limit.
   */
  setToMaxTime: (index: number) => (() => void) | undefined;
  /** True while a Qualified has a time or fault problem; Save stays off. */
  qualifiedBlocked: boolean;
  /** A typed time that is not a valid time yet; the sheet cannot be saved (MYK9-1503). */
  hasUnresolvedTime: boolean;
  reset: () => void;
}

/** The entries table stores area1..area5 times (area 5 since MYK9-2068). */
const STORED_AREA_COLUMNS = 5;

function secondsOf(time: string | undefined): number {
  const parsed = time ? parseDuration(time, 'search') : null;
  return parsed?.ok ? parsed.seconds : 0;
}

/**
 * Only five area times are stored, so a reopened sheet with more areas cannot rebuild
 * the extra area's time. Its total is the saved total moved by what the judge changed.
 */
function savedTotalPlusChanges(existingScore: ScoreData, areas: AreaScore[]): string {
  const change = areas.reduce(
    (sum, area, i) => sum + secondsOf(area.time) - secondsOf(existingScore.areaTimes[i]),
    0
  );
  const total = secondsOf(existingScore.searchTime) + change;
  return formatSecondsAsMSSCC(Math.max(0, Math.round(total * 100) / 100));
}

function initializeAreas(
  rules: ResolvedClassRules,
  areaNames?: string[],
  existingScore?: ScoreData
): AreaScore[] {
  const count = rules.areaCount || 1;
  return Array.from({ length: count }, (_, i) => {
    const name = areaNames?.[i] ?? `Area ${i + 1}`;
    const key = name.toLowerCase();
    const existingArea = existingScore?.areas?.[key];

    if (existingArea) {
      return {
        areaName: name,
        time: existingScore?.areaTimes?.[i] ?? '',
        found: existingArea.includes('FOUND') && !existingArea.includes('NOT FOUND'),
        correct: existingArea.includes('CORRECT') && !existingArea.includes('INCORRECT'),
      };
    }

    return { areaName: name, time: '', found: false, correct: false };
  });
}

export function useScoresheetScoring(config: ScoresheetScoringConfig): ScoresheetScoringReturn {
  const {
    rules,
    areaNames,
    existingScore,
    recordFinds = true,
    qualifiedRules,
    timerKey,
    excusedReasonRequired = false,
  } = config;

  const [areas, setAreas] = useState<AreaScore[]>(() =>
    initializeAreas(rules, areaNames, existingScore)
  );
  const [qualifying, setQualifyingRaw] = useState<ExtendedResult | ''>(
    (existingScore?.resultText as ExtendedResult) ?? ''
  );
  const [nonQualifyingReason, setNonQualifyingReasonRaw] = useState(
    existingScore?.nonQualifyingReason ?? ''
  );
  // Kept in step with every write, like qualifyingRef, so a timer callback sees it.
  const reasonRef = useRef(existingScore?.nonQualifyingReason ?? '');
  const setNonQualifyingReason = useCallback((value: string) => {
    reasonRef.current = value;
    setNonQualifyingReasonRaw(value);
  }, []);
  const [faultCount, setFaultCount] = useState(existingScore?.faultCount ?? 0);
  const disqualifyReasonMissing = qualifying === 'DQ' && !nonQualifyingReason.trim();
  const excusedReasonMissing =
    excusedReasonRequired && qualifying === 'EX' && !nonQualifyingReason.trim();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  // React state updates after the current event. A ref closes the gap where a
  // rapid double tap can enter handleSubmit twice before isSubmitting renders.
  const submitInFlightRef = useRef(false);
  // Saved find totals cannot be rebuilt from per-area flags (only the totals are
  // stored), so while the judge has not touched a found/correct flag a
  // correction keeps the saved totals instead of recomputing them from defaults.
  const findFlagsEditedRef = useRef(false);

  // The current result, kept in step with every write so a timer callback that
  // captured an older render still sees what the judge chose.
  const qualifyingRef = useRef<ExtendedResult | ''>(qualifying);

  const setQualifying = useCallback((value: ExtendedResult | '') => {
    qualifyingRef.current = value;
    setQualifyingRaw(value);
    if (value === 'EX' || value === 'DQ') {
      findFlagsEditedRef.current = true;
      setFaultCount(0);
      setAreas(prev => prev.map(area => ({ ...area, found: false, correct: false })));
    }
  }, []);

  const applyMaxTimeNQ = useCallback(() => {
    const chosen = qualifyingRef.current;
    if (chosen === 'DQ' || chosen === 'EX' || chosen === 'ABS') return;
    // An NQ reason already set, by the judge or an earlier expiry, stays (MYK9-2008).
    if (chosen === 'NQ' && reasonRef.current.trim()) return;
    setQualifying('NQ');
    setNonQualifyingReason('Max Time');
  }, [setQualifying, setNonQualifyingReason]);

  const handleAreaUpdate = useCallback(
    (index: number, field: keyof AreaScore, value: AreaScore[keyof AreaScore]) => {
      if (field === 'found' || field === 'correct') findFlagsEditedRef.current = true;
      setAreas(prev => prev.map((area, i) => (i === index ? { ...area, [field]: value } : area)));
    },
    []
  );

  const setToMaxTime = useCallback(
    (index: number) => {
      const limit = maxTimeForArea(rules, index);
      return limit > 0
        ? () => handleAreaUpdate(index, 'time', formatDuration(limit, 'search'))
        : undefined;
    },
    [rules, handleAreaUpdate]
  );

  const calculateTotalTime = useCallback((): string => {
    const validTimes = areas.filter(area => area.time && area.time !== '').map(area => area.time);

    if (validTimes.length === 0) return '0.00';
    if (validTimes.length === 1) return validTimes[0];

    // Unreadable text counts for nothing here: validate() refuses to submit it.
    const totalSeconds = validTimes.reduce((sum, time) => {
      const parsed = parseDuration(time, 'search');
      return parsed.ok ? sum + parsed.seconds : sum;
    }, 0);

    return formatSecondsAsMSSCC(totalSeconds);
  }, [areas]);

  // Positions line up with the stored columns: index >= areas.length is a carried time.
  // A carried time must also fit the limit the server holds that area to, or the save would be
  // refused for it; one that does not fit is dropped, as before (MYK9-2927).
  const carriedTimes = useMemo(
    () =>
      (existingScore?.areaTimes ?? []).slice(areas.length).map((time, i) => {
        const limit = rules.storedAreaMaxTimeSeconds?.[areas.length + i] ?? rules.maxTimeSeconds;
        return time && (limit <= 0 || secondsOf(time) <= limit) ? time : '';
      }),
    [existingScore, areas.length, rules.storedAreaMaxTimeSeconds, rules.maxTimeSeconds]
  );
  const carriedAreas = useMemo(
    () =>
      carriedTimes.flatMap((time, i) =>
        time ? [{ areaName: `Area ${areas.length + i + 1}`, time }] : []
      ),
    [carriedTimes, areas.length]
  );
  const totalWithCarried = useCallback((): string => {
    const own = calculateTotalTime();
    if (carriedAreas.length === 0) return own;
    const carried = carriedAreas.reduce((sum, a) => sum + secondsOf(a.time), 0);
    return formatSecondsAsMSSCC(Math.round((secondsOf(own) + carried) * 100) / 100);
  }, [calculateTotalTime, carriedAreas]);

  const hasUnresolvedTime = areas.some(area => isUnresolvedDuration(area.time, 'search'));

  // A Qualified must carry a real time and stay within the limits (MYK9-2004).
  // The sheet never changes the result: it names the problem and Save stays off.
  const checkQualified = qualifiedRules !== undefined && qualifying === 'Q';
  const qualifiedTimeProblemList = useMemo(
    () =>
      checkQualified
        ? qualifiedTimeProblems(
            areas,
            rules,
            qualifiedRules?.keepUnstoredAreaBlank && secondsOf(existingScore?.searchTime) > 0
              ? index => !existingScore?.areaTimes?.[index]
              : undefined
          )
        : areas.map(() => null),
    [checkQualified, areas, rules, qualifiedRules?.keepUnstoredAreaBlank, existingScore]
  );
  const qualifiedFaultProblemText = checkQualified
    ? qualifiedFaultProblem(faultCount, qualifiedRules?.faultLimit)
    : null;
  const qualifiedBlocked =
    qualifiedFaultProblemText !== null || qualifiedTimeProblemList.some(p => p !== null);

  const buildScoreData = useCallback(
    (extra?: Partial<ScoreData>): ScoreData => {
      const keepSavedFinds = existingScore !== undefined && !findFlagsEditedRef.current;
      const areaResults: Record<string, string> = {};
      areas.forEach(area => {
        areaResults[area.areaName.toLowerCase()] = recordFinds
          ? `${area.time}${area.found ? ' FOUND' : ' NOT FOUND'}${area.correct ? ' CORRECT' : ' INCORRECT'}`
          : area.time;
      });

      carriedAreas.forEach(area => {
        areaResults[area.areaName.toLowerCase()] = recordFinds
          ? `${area.time} NOT FOUND INCORRECT`
          : area.time;
      });

      return {
        resultText: qualifying || 'NQ',
        searchTime:
          existingScore && areas.length > STORED_AREA_COLUMNS
            ? savedTotalPlusChanges(existingScore, areas)
            : totalWithCarried() || '0.00',
        nonQualifyingReason: qualifying === 'Q' ? undefined : nonQualifyingReason || undefined,
        areas: areaResults,
        areaTimes: [...areas.map(a => a.time), ...carriedTimes],
        // A saved score keeps its totals (MYK9-1025: a time-only correction
        // changes nothing else); a new score on a sheet with no find controls
        // saves 0 (MYK9-1767).
        correctCount: keepSavedFinds
          ? existingScore.correctCount
          : !recordFinds
            ? 0
            : areas.filter(a => a.correct).length,
        incorrectCount: keepSavedFinds
          ? existingScore.incorrectCount
          : !recordFinds
            ? 0
            : areas.filter(a => !a.correct && a.time !== '').length,
        faultCount,
        finishCallErrors: existingScore?.finishCallErrors ?? 0,
        points: existingScore?.points ?? 0,
        ...extra,
      };
    },
    [
      areas,
      qualifying,
      nonQualifyingReason,
      faultCount,
      totalWithCarried,
      carriedAreas,
      carriedTimes,
      existingScore,
      recordFinds,
    ]
  );

  const validate = useCallback((): ValidationResult => {
    const errors: string[] = [];
    const warnings: string[] = [];

    if (!qualifying) {
      errors.push('No result selected');
    }

    if (disqualifyReasonMissing) {
      errors.push('A disqualification needs a reason');
    }

    if (excusedReasonMissing) {
      errors.push('An excusal needs a reason');
    }

    qualifiedTimeProblemList.forEach(problem => {
      if (problem) errors.push(problem);
    });
    if (qualifiedFaultProblemText) errors.push(qualifiedFaultProblemText);

    // Nothing is saved that the field's preview did not show (MYK9-1503).
    areas.forEach(area => {
      if (isUnresolvedDuration(area.time, 'search')) {
        errors.push(`${area.areaName} time is not a valid time`);
      }
    });

    if (rules.maxTimeSeconds > 0) {
      const totalTime = calculateTotalTime();
      if (totalTime !== '0.00') {
        const parsedTotal = parseDuration(totalTime, 'search');
        const totalSeconds = parsedTotal.ok ? parsedTotal.seconds : 0;
        if (totalSeconds > rules.maxTimeSeconds) {
          warnings.push(
            `Time ${totalTime} exceeds max ${Math.floor(rules.maxTimeSeconds / 60)}:${String(rules.maxTimeSeconds % 60).padStart(2, '0')}`
          );
        }
      }
    }

    return { valid: errors.length === 0, errors, warnings };
  }, [
    qualifying,
    disqualifyReasonMissing,
    excusedReasonMissing,
    areas,
    rules.maxTimeSeconds,
    calculateTotalTime,
    qualifiedTimeProblemList,
    qualifiedFaultProblemText,
  ]);

  const handleSubmit = useCallback(
    async (onSubmit: (data: ScoreData) => void | Promise<void>, extra?: Partial<ScoreData>) => {
      if (submitInFlightRef.current) return;
      const validation = validate();
      if (!validation.valid) return;

      submitInFlightRef.current = true;
      setIsSubmitting(true);
      setSubmitError(null);
      let submissionAccepted = true;
      try {
        await onSubmit(buildScoreData(extra));
        if (timerKey) clearRunTimers(timerKey);
      } catch (err) {
        submissionAccepted = false;
        setSubmitError(err instanceof Error ? err.message : 'Score submission failed');
      } finally {
        // A successful optimistic write may resolve while this scoresheet
        // remains mounted (for example, the at-show Saved/Correct flow). Keep
        // the synchronous guard latched until the caller resets or unmounts so
        // a second tap cannot enqueue the same score. Failed writes throw,
        // which clears the guard for a retry.
        if (!submissionAccepted) submitInFlightRef.current = false;
        setIsSubmitting(false);
      }
    },
    [validate, buildScoreData, timerKey]
  );

  const reset = useCallback(() => {
    submitInFlightRef.current = false;
    setAreas(initializeAreas(rules, areaNames));
    qualifyingRef.current = '';
    setQualifyingRaw('');
    setNonQualifyingReason('');
    setFaultCount(0);
    setSubmitError(null);
  }, [rules, areaNames, setNonQualifyingReason]);

  return {
    areas,
    qualifying,
    setQualifying,
    nonQualifyingReason,
    disqualifyReasonMissing,
    excusedReasonMissing,
    applyMaxTimeNQ,
    setNonQualifyingReason,
    faultCount,
    setFaultCount,
    isSubmitting,
    submitError,
    handleAreaUpdate,
    calculateTotalTime,
    handleSubmit,
    buildScoreData,
    validate,
    carriedAreas,
    totalWithCarried,
    readBackAreas: [...areas, ...carriedAreas],
    qualifiedTimeProblems: qualifiedTimeProblemList,
    qualifiedFaultProblem: qualifiedFaultProblemText,
    qualifiedBlocked,
    setToMaxTime,
    hasUnresolvedTime,
    reset,
  };
}
