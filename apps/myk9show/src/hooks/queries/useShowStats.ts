import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/services/database/supabaseClient';
import { queryKeys, cacheStrategies } from '@/lib/queryClient';
import { fetchKeysetPages } from '@/services/replication/keysetPager';
import type { StatsEntry } from '@/components/analytics/analytics-utils';
import { ACTIVE_JUDGE_ASSIGNMENT_STATUSES } from '@/services/database/judges/assignmentStatus';
import { attributeClassJudges, type ClassJudgeAssignmentRow } from './attributeClassJudges';
import { mapRowToStatsEntry, STATS_ENTRY_SELECT, type StatsTrialMeta } from './statsEntryMapper';

interface ShowStatsData {
  entries: StatsEntry[];
  judgeLookupFailed: boolean;
}

async function fetchShowEntries(showId: string): Promise<ShowStatsData> {
  // MYK9-3456: paged, because one request stops at PostgREST's max_rows and says nothing.
  const entryData = (await fetchKeysetPages({
    base: () =>
      supabase
        .from('view_authenticated_entry_results')
        .select(STATS_ENTRY_SELECT)
        .eq('show_id', showId),
    cursor: 'id',
  })) as Record<string, unknown>[];

  if (entryData.length === 0) return { entries: [], judgeLookupFailed: false };

  // Trial metadata from classes (can't join through views), by show rather than by id list: a
  // large show's class ids do not fit in one URL. Beside it, which person judges each class,
  // for the Judge filter.
  const [{ data: classData, error: classError }, assignments] = await Promise.all([
    supabase
      .from('classes')
      .select('id, trial_id, trials!inner(show_id, trial_date:date, trial_number, name)')
      .eq('trials.show_id', showId),
    supabase
      .from('judge_assignments')
      .select('class_id, person_id, status')
      .eq('show_id', showId)
      .in('status', [...ACTIVE_JUDGE_ASSIGNMENT_STATUSES]),
  ]);

  if (classError) throw classError;

  // A failed judge lookup must not discard the stats: return them with no attribution and let
  // the filter say it is unavailable.
  const judgeLookupFailed = !!assignments.error;
  const classJudges = judgeLookupFailed
    ? new Map<string, string>()
    : attributeClassJudges((assignments.data ?? []) as ClassJudgeAssignmentRow[]);

  const classTrialMap = new Map<string, StatsTrialMeta>();
  for (const cls of classData || []) {
    const trial = cls.trials as unknown as Record<string, unknown>;
    classTrialMap.set(cls.id as string, {
      trialDate: (trial?.trial_date as string) || '',
      trialName: (trial?.name as string) || '',
      trialNumber: (trial?.trial_number as string) || '',
      judgeIds: classJudges.has(cls.id as string) ? [classJudges.get(cls.id as string)!] : [],
    });
  }

  return {
    entries: entryData.map(row =>
      mapRowToStatsEntry(row, classTrialMap.get(row.class_id as string))
    ),
    judgeLookupFailed,
  };
}

export function useShowStats(showId: string | undefined) {
  const query = useQuery({
    queryKey: queryKeys.showStats(showId || ''),
    queryFn: () => fetchShowEntries(showId!),
    enabled: !!showId,
    ...cacheStrategies.moderate,
  });
  return {
    ...query,
    data: query.data?.entries,
    /** True when judge assignments could not be read; entries then carry no judge. */
    judgeLookupFailed: query.data?.judgeLookupFailed ?? false,
  };
}
