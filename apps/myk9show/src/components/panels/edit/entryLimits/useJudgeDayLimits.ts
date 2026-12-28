import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/services/database/supabaseClient';
import { waitListSettingsQueryOptions } from '@/components/shows/waitListSettingsQuery';
import { waitListSettingsKey } from '@/components/shows/useWaitListSwitch';
import { judgeDaysIfCurrent } from '@/hooks/queries/judgeDaysIfCurrent';
import { judgeDayCapacityKey, useJudgeDayCapacity } from '@/hooks/queries/useJudgeDayCapacity';
import { classAvailabilityQueryKey } from '@/hooks/useClassAvailability';
import { useIsOnline } from '@/hooks/useNetworkStatus';
import { useOptionalReplicationSyncActions } from '@/hooks/useOptionalReplicationSyncActions';
import { setJudgeDayCapacity } from '@/services/database/judges/judgeDayCapacity';
import { queryKeys } from '@/lib/queryClient';
import { judgeDayKey } from '@/components/shows/wizard/steps/wizardLimits';

export interface JudgeDayLimit {
  key: string;
  judgeId: string;
  judgeName: string;
  date: string;
  entries: number;
  /** This judge-day's own limit; null when it uses the show's number. */
  own: number | null;
}

interface AssignmentOverride {
  person_id: string | null;
  class_id: string | null;
  day_capacity_override: number | null;
}

/**
 * The show's judge-day limits (MYK9-3700). Online-only, like the figures they are: the server
 * names the judge-days and counts them, and says which have a limit of their own.
 */
export function useJudgeDayLimits(showId: string) {
  const isOnline = useIsOnline();
  const queryClient = useQueryClient();
  const syncTable = useOptionalReplicationSyncActions()?.syncTable;
  const capacity = useJudgeDayCapacity(showId);
  // Read afresh, like the figures it is shown beside: another secretary may have changed it.
  const settings = useQuery({
    ...waitListSettingsQueryOptions(showId),
    staleTime: 0,
    refetchOnMount: 'always',
  });
  const overridesKey = [queryKeys.show(showId), 'judge-day-overrides'] as const;
  const overrides = useQuery({
    queryKey: overridesKey,
    staleTime: 0,
    refetchOnMount: 'always',
    queryFn: async (): Promise<AssignmentOverride[]> => {
      const { data, error } = await supabase
        .from('judge_assignments')
        .select('person_id, class_id, day_capacity_override')
        .eq('show_id', showId)
        .eq('status', 'confirmed');
      if (error) throw new Error(error.message);
      return data ?? [];
    },
  });

  const serverDays = judgeDaysIfCurrent(capacity, isOnline);
  // A read that failed leaves the old answer behind: that is not the stored limit.
  const defaultLimit = settings.isError
    ? null
    : (settings.data?.config.defaultJudgeDayCapacity ?? null);
  const rows: JudgeDayLimit[] | null =
    serverDays && overrides.data && !overrides.isError && defaultLimit !== null
      ? serverDays
          .map(day => {
            // The server's own rule: the highest override among the day's assignments.
            const own = overrides.data
              .filter(
                a =>
                  a.person_id === day.judgeId && !!a.class_id && day.classIds.includes(a.class_id)
              )
              .reduce((most, a) => Math.max(most, a.day_capacity_override ?? 0), 0);
            return {
              key: judgeDayKey(day.judgeId, day.showDate),
              judgeId: day.judgeId,
              judgeName: day.judgeName,
              date: day.showDate,
              entries: day.confirmedCount,
              own: own || null,
            };
          })
          .sort((a, b) => a.date.localeCompare(b.date) || a.judgeName.localeCompare(b.judgeName))
      : null;

  /** Writes the show's number first, then each changed judge-day. */
  const save = async (changes: {
    defaultLimit: number | null;
    days: ReadonlyArray<{ judgeId: string; date: string; limit: number | null }>;
  }) => {
    if (!navigator.onLine) throw new Error('offline');
    try {
      if (changes.defaultLimit !== null) {
        const { data, error } = await supabase
          .from('shows')
          .update({ default_judge_day_capacity: changes.defaultLimit })
          .eq('id', showId)
          .select('id');
        if (error) throw new Error(error.message);
        // A permission refusal can come back as success with no row changed.
        if (data?.length !== 1) throw new Error('The judge limit was not saved.');
      }
      for (const day of changes.days) {
        await setJudgeDayCapacity(showId, day.judgeId, day.date, day.limit);
      }
    } finally {
      // Some writes may have landed before one failed: read what is really stored.
      await Promise.all(
        [
          judgeDayCapacityKey(showId),
          classAvailabilityQueryKey(showId),
          waitListSettingsKey(showId),
          overridesKey,
        ].map(queryKey => queryClient.invalidateQueries({ queryKey }))
      );
      void syncTable?.('shows');
      void syncTable?.('judge_assignments')?.catch(() => undefined);
    }
  };

  const failed = settings.isError || overrides.isError || !!capacity.error;

  return { rows, defaultLimit, isOnline, failed, save };
}
