/**
 * Hook for fetching class availability for a show.
 *
 * Every capacity fact comes from `get_show_class_availability`, a SECURITY
 * DEFINER read that counts every entry in the class, not the rows the caller's
 * RLS returns (MYK9-705). It applies the same rule the entry submit enforces:
 * `evaluate_entry_capacity`'s class count and `get_judge_day_capacity_live`'s
 * self-service judge-day figure (migration 20260925004700). Counts and flags
 * only; no other exhibitor's rows reach the client.
 */

import { useCallback } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { classAvailabilityQueryKey } from './classAvailabilityQueryKey';
import { logger } from '@/services/LoggingService';

export interface ClassAvailability {
  classId: string;
  className: string;
  element: string | null;
  level: string;
  section: string | null;
  /**
   * `classes.status` as stored ('upcoming' | 'setup' | 'in_progress' |
   * 'completed' | 'cancelled'). The registration wizard refuses a class the
   * judge has already started (MYK9-516); read it through
   * `getClassEntryWindow`, never by comparing the raw string.
   */
  status: string | null;
  /**
   * True when this class is actually RUNNING or has run, whatever `status` says.
   *
   * `classes.status` only flips to 'in_progress' once the first score lands
   * (`refresh_class_scoring_state`), so between "dogs are in the ring" and
   * "somebody scored one" the column still reads 'upcoming'. Ringside never
   * trusts the column alone either — `getEffectiveClassStatus` derives the same
   * thing from `is_in_ring` / scoring state — and neither may the wizard, or the
   * guard is open for exactly the window it exists to close (MYK9-516).
   *
   * Computed by the server over EVERY entry in the class, with the predicate
   * `submit_show_entries` refuses a started class on (`is_in_ring` or
   * `is_scored`), so another exhibitor's dog in the ring counts.
   */
  hasStarted: boolean;
  /**
   * `classes.entry_fee`, the class's own fee (MYK9-1931); null or 0 means the show's fee
   * applies. Carried so the class step prices this fallback source like the others (MYK9-3160).
   */
  entryFee?: number | null;
  trialId: string;
  trialName: string;
  trialDate: string;
  /** The trial's planned start clock time, when the club set one (MYK9-2122). */
  trialPlannedStartTime?: string | null;
  /** The trial's IANA time zone, when stored. */
  trialTimezone?: string | null;
  entryLimit: number;
  currentEntries: number;
  /** Spots left in the class, its judge's day, its trial and the show's total limit. */
  spotsAvailable: number;
  waitlistCount: number;
  /** No spot now: the class, its judge's day, its trial or the show is full. */
  isFull: boolean;
  /**
   * MYK9-3355: the class or its judge's day is full, leaving the show's total out. A class
   * change keeps the entry's show spot, so it reads this, not `isFull`. Absent = `isFull`.
   */
  classOrJudgeDayFull?: boolean;
  /** MYK9-3355: the show's entry spots left under its total limit; null or absent = no limit. */
  showRemaining?: number | null;
  /** MYK9-3672: the trial's entry spots left under its own limit; null or absent = no limit. */
  trialRemaining?: number | null;
  hasWaitlist: boolean;
  allowsWaitlist: boolean;
  // Judge-day capacity fields
  judgeId: string | null;
  judgeDayFull: boolean;
  /** Self-service spots left on the tightest judge day; 0 when no judge is assigned. */
  judgeDayAvailable: number;
}

interface UseClassAvailabilityOptions {
  enabled?: boolean;
}

interface ClassWithTrialRow {
  id: string;
  name: string;
  element: string | null;
  level: string | null;
  section: string | null;
  status: string | null;
  max_entries: number | null;
  allow_waitlist: boolean | null;
  entry_fee: number | string | null;
  trial_id: string;
  trials: {
    id: string;
    name: string;
    date: string;
    planned_start_time: string | null;
    timezone: string | null;
    show_id: string;
  };
}

interface UseClassAvailabilityResult {
  classes: ClassAvailability[];
  isLoading: boolean;
  error: string | null;
  refetch: () => Promise<void>;
  totalSpotsAvailable: number;
  fullClasses: number;
}

/**
 * Said when the server returned no counts for a class the caller can see. A
 * missing count is never read as "open": that is the MYK9-705 failure again.
 */
export const CLASS_AVAILABILITY_UNREADABLE =
  'Class availability could not be read for this show. Please try again.';

export { classAvailabilityQueryKey };

function errorMessage(error: unknown): string {
  return (error as { message?: string }).message ?? String(error);
}

export function useClassAvailability(
  showId: string | undefined,
  options: UseClassAvailabilityOptions = {}
): UseClassAvailabilityResult {
  const { enabled = true } = options;

  const fetchClassAvailability = useCallback(async (): Promise<ClassAvailability[]> => {
    if (!showId) return [];

    try {
      const { data: classData, error: classError } = await supabase
        .from('classes')
        .select(
          `
          id,
          name,
          element,
          level,
          section,
          status,
          max_entries,
          allow_waitlist,
          entry_fee,
          trial_id,
          trials!inner (
            id,
            name,
            date,
            planned_start_time,
            timezone,
            show_id
          )
        `
        )
        .eq('trials.show_id', showId)
        .order('level');

      if (classError) {
        logger.error(
          'Error fetching classes',
          'useClassAvailability',
          { showId },
          classError as Error
        );
        throw new Error(errorMessage(classError));
      }

      if (!classData || classData.length === 0) {
        return [];
      }

      const { data: countRows, error: countError } = await supabase.rpc(
        'get_show_class_availability',
        { p_show_id: showId }
      );

      if (countError) {
        logger.error(
          'Error fetching class availability counts',
          'useClassAvailability',
          { showId },
          countError as Error
        );
        throw new Error(errorMessage(countError));
      }

      const countsByClass = new Map((countRows ?? []).map(count => [count.class_id, count]));

      return (classData as ClassWithTrialRow[]).map(cls => {
        const counts = countsByClass.get(cls.id);
        if (!counts) {
          logger.error('No availability counts for a visible class', 'useClassAvailability', {
            showId,
            classId: cls.id,
          });
          throw new Error(CLASS_AVAILABILITY_UNREADABLE);
        }

        const trial = cls.trials;
        const entryLimit = cls.max_entries ?? 0;
        const judgeId = counts.judge_id;
        const judgeDayAvailable = counts.judge_day_available ?? 0;
        // MYK9-3355: the spots left are the smallest of every limit that applies: the class's own,
        // its judge's day, its trial's and the show's total. A class with none of them reads 0 (no limit), as
        // before; `entryLimit === 0` says "no limit" to the readers.
        const showRemaining: number | null =
          typeof counts.show_remaining === 'number' ? Math.max(0, counts.show_remaining) : null;
        const showFull = showRemaining === 0;
        const trialRemaining: number | null =
          typeof counts.trial_remaining === 'number' ? Math.max(0, counts.trial_remaining) : null;
        const classOrJudgeDayFull = counts.class_full || counts.judge_day_full;
        const limits = [
          ...(counts.class_full ? [0] : []),
          ...(entryLimit > 0 ? [Math.max(0, entryLimit - counts.entry_count)] : []),
          ...(judgeId ? [judgeDayAvailable] : []),
          ...(showRemaining !== null ? [showRemaining] : []),
          ...(trialRemaining !== null ? [trialRemaining] : []),
        ];
        const spotsAvailable = limits.length > 0 ? Math.min(...limits) : 0;

        return {
          classId: cls.id,
          className: cls.name,
          element: cls.element,
          level: cls.level ?? 'Open',
          section: cls.section,
          status: cls.status,
          hasStarted: counts.has_started,
          entryFee: cls.entry_fee == null ? null : Number(cls.entry_fee),
          trialId: trial.id,
          trialName: trial.name,
          trialDate: trial.date,
          trialPlannedStartTime: trial.planned_start_time,
          trialTimezone: trial.timezone,
          entryLimit,
          currentEntries: counts.entry_count,
          spotsAvailable,
          waitlistCount: counts.waitlist_count,
          isFull: classOrJudgeDayFull || showFull || trialRemaining === 0,
          classOrJudgeDayFull,
          showRemaining,
          trialRemaining,
          hasWaitlist: counts.waitlist_count > 0,
          allowsWaitlist: counts.allow_waitlist,
          judgeId,
          judgeDayFull: counts.judge_day_full,
          judgeDayAvailable,
        };
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to fetch class availability';
      logger.error(
        'Failed to fetch class availability',
        'useClassAvailability',
        { showId },
        err as Error
      );
      throw new Error(message);
    }
  }, [showId]);

  const query = useQuery({
    queryKey: classAvailabilityQueryKey(showId),
    queryFn: fetchClassAvailability,
    enabled: Boolean(showId && enabled),
  });

  const classes = showId && enabled ? (query.data ?? []) : [];
  const isLoading = Boolean(showId && enabled && (query.isLoading || query.isFetching));
  const error = query.error instanceof Error ? query.error.message : null;
  const queryRefetch = query.refetch;

  const refetch = useCallback(async () => {
    await queryRefetch();
  }, [queryRefetch]);

  // Every class shares its trial's limit (MYK9-3672) and the show's (MYK9-3355), so the sum never
  // exceeds either.
  const showRemaining = classes.find(cls => typeof cls.showRemaining === 'number')?.showRemaining;
  const spotsByTrial = new Map<string, number>();
  for (const cls of classes) {
    const sum = (spotsByTrial.get(cls.trialId) ?? 0) + cls.spotsAvailable;
    spotsByTrial.set(cls.trialId, Math.min(sum, cls.trialRemaining ?? Infinity));
  }
  const classSpotsTotal = [...spotsByTrial.values()].reduce((sum, spots) => sum + spots, 0);
  const totalSpotsAvailable =
    typeof showRemaining === 'number' ? Math.min(classSpotsTotal, showRemaining) : classSpotsTotal;
  const fullClasses = classes.filter(cls => cls.isFull).length;

  return {
    classes,
    isLoading,
    error,
    refetch,
    totalSpotsAvailable,
    fullClasses,
  };
}
