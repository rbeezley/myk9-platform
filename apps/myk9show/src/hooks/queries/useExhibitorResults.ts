/**
 * Hook for fetching scored results for the current user's dogs.
 * Queries the authenticated result view for own entries that have been scored.
 */
import { SHOW_NOT_PUBLISHED_LABEL } from '@/lib/showNotPublished';
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/services/database/supabaseClient';
import { useDogsQuery } from './useDogsDatabase';
import { cacheStrategies } from '@/lib/queryClient';
import { viewerScope } from '@/lib/viewerScopedQueryKey';
import { useViewerId } from '@/hooks/useViewerId';
import { useExhibitorProfile } from '@/hooks/useExhibitorProfile';
import type { ResultStatus } from '@/components/common/ResultBadge';
import {
  OPEN_DOG_PAGE_STALE_MS,
  useExhibitorResultsReplicaRefresh,
  useOpenDogPagePollMs,
} from './useExhibitorResultsRefresh';

export interface ExhibitorResult {
  id: string;
  dogId: string;
  dogName: string;
  dogCallName: string;
  showId: string;
  classId: string;
  trialId?: string | null;
  /** `trials.registry_id` of the trial; null when the trial could not be read. */
  registryId?: string | null;
  className: string;
  classLevel: string | null;
  classElement: string | null;
  /** `classes.section` (UKC A or B); null when the class has none or could not be read. */
  classSection?: string | null;
  /** `trials.trial_number`: the order of two trials on one day. */
  trialNumber?: string | null;
  /** MYK9-2766: null while the view withholds the result (scored, class not posted yet). */
  resultText: 'Q' | 'NQ' | 'ABS' | 'EX' | 'DQ' | 'WD' | 'pending' | null;
  /** MYK9-2766: null while the view withholds the result (scored, class not posted yet). */
  resultStatus: ResultStatus | null;
  searchTimeSeconds: number | null;
  totalFaults: number | null;
  /** MYK9-3916: why an NQ run did not qualify; null until posted, and for other dogs. */
  disqualificationReason?: string | null;
  finalPlacement: number | null;
  scoringCompletedAt: string | null;
  showName: string;
  showDate: string;
  /** MYK9-263/MYK9-805: null/absent until the secretary releases the class —
   *  placement stays withheld and the result reads "preliminary" until then.
   *  Optional so hand-built fixtures that predate the release check keep
   *  compiling; the mapper below always sets it on a real query result. */
  resultsReleasedAt?: string | null;
  /** `classes.judge_signed_off_at`: preliminary until set (MYK9-2709). */
  judgeSignedOffAt?: string | null;
}

const PAGE_SIZE = 1000;
/** Ids per `.in()` read: 1,000 UUIDs make a GET URL a gateway can reject (refundEntryForms). */
const IDS_PER_REQUEST = 150;

async function fetchExhibitorResults(dogIds: string[]) {
  if (dogIds.length === 0) return [];

  const rows: Record<string, unknown>[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from('view_authenticated_entry_results')
      .select(
        `
      id,
      dog_id,
      dog_name,
      dog_call_name,
      show_id,
      class_id,
      trial_id,
      class_name,
      class_level,
      class_element,
      result_text,
      result_status,
      search_time_seconds,
      total_faults,
      disqualification_reason,
      final_placement,
      scoring_completed_at,
      show_name,
      show_start_date,
      class_results_released_at
    `
      )
      .in('dog_id', dogIds)
      .eq('is_scored', true)
      // MYK9-1177: the view keeps an owner's own soft-deleted entries. Deleting a
      // show or class tombstones its entries (soft_delete_show / soft_delete_class),
      // so this one filter also hides history from deleted shows and classes.
      .is('deleted_at', null)
      .order('scoring_completed_at', { ascending: false })
      .order('id', { ascending: false })
      .range(from, from + PAGE_SIZE - 1);

    if (error) throw error;
    const page = (data || []) as Record<string, unknown>[];
    rows.push(...page);
    if (page.length < PAGE_SIZE) break;
  }

  // The result view names the show start date, which can precede this trial
  // by several days. Resolve actual trial dates before publishing the history, and
  // each trial's registry, which title progress is counted by (MYK9-3360).
  const trialIds = [
    ...new Set(rows.map(row => row.trial_id).filter((id): id is string => typeof id === 'string')),
  ];
  const trialsById = new Map<
    string,
    { date: string; registry_id: string; trial_number: string | null }
  >();
  for (let from = 0; from < trialIds.length; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from('trials')
      .select('id, date, registry_id, trial_number')
      .in('id', trialIds.slice(from, from + PAGE_SIZE));
    if (error) throw error;
    for (const trial of data ?? []) trialsById.set(trial.id, trial);
  }

  // MYK9-2709: a posted result reads preliminary until the judge initials. The result view does
  // not carry the initials, so read them from the classes; an unreadable class stays preliminary.
  // The class section comes with them: UKC champion titles count B section legs only.
  const classIds = [
    ...new Set(rows.map(row => row.class_id).filter((id): id is string => typeof id === 'string')),
  ];
  const judgeSignedOff = new Map<string, string | null>();
  const sections = new Map<string, string | null>();
  for (let from = 0; from < classIds.length; from += IDS_PER_REQUEST) {
    const { data, error } = await supabase
      .from('classes')
      .select('id, judge_signed_off_at, section')
      .in('id', classIds.slice(from, from + IDS_PER_REQUEST));
    if (error) throw error;
    for (const cls of data ?? []) {
      judgeSignedOff.set(cls.id, cls.judge_signed_off_at);
      sections.set(cls.id, cls.section);
    }
  }

  const mapped = rows.map((row: Record<string, unknown>): ExhibitorResult => ({
    id: row.id as string,
    dogId: row.dog_id as string,
    dogName: row.dog_name as string,
    dogCallName: (row.dog_call_name as string) || (row.dog_name as string),
    showId: row.show_id as string,
    classId: row.class_id as string,
    trialId: row.trial_id as string | null,
    registryId: trialsById.get(row.trial_id as string)?.registry_id ?? null,
    className: (row.class_name as string) || 'Unknown Class',
    classLevel: row.class_level as string | null,
    classElement: row.class_element as string | null,
    classSection: sections.get(row.class_id as string) ?? null,
    trialNumber: trialsById.get(row.trial_id as string)?.trial_number ?? null,
    resultText: (row.result_text as ExhibitorResult['resultText']) ?? null,
    resultStatus: (row.result_status as ResultStatus | null) ?? null,
    searchTimeSeconds: row.search_time_seconds as number | null,
    totalFaults: row.total_faults as number | null,
    disqualificationReason: (row.disqualification_reason as string | null) ?? null,
    finalPlacement: row.final_placement as number | null,
    scoringCompletedAt: row.scoring_completed_at as string | null,
    showName: (row.show_name as string) || SHOW_NOT_PUBLISHED_LABEL,
    // A trial row the viewer cannot read must not blank the date: fall back to
    // the show start date. '' means no date is known at all; date parsers
    // downstream (titles, stats) need a date or '', so the view labels that
    // case itself (PastResultsSection).
    showDate: trialsById.get(row.trial_id as string)?.date || (row.show_start_date as string) || '',
    resultsReleasedAt: (row.class_results_released_at as string | null) ?? null,
    judgeSignedOffAt: judgeSignedOff.get(row.class_id as string) ?? null,
  }));

  // Newest trial date first (scoring order can disagree with it); undated rows
  // last, scoring time breaking ties.
  return mapped.sort(
    (a, b) =>
      (b.showDate || '').localeCompare(a.showDate || '') ||
      (b.scoringCompletedAt || '').localeCompare(a.scoringCompletedAt || '')
  );
}

/**
 * Fetches scored results for dogs owned by the current user. A title card can
 * narrow this to one dog without loading every owned dog's career history.
 * Returns results ordered by most recent scoring date.
 *
 * The viewer is read here rather than passed in, unlike `useMyPayments`. These
 * results reach the UI through `useTitleProgress` and
 * `usePerformanceStatistics` and then through half a dozen dog cards, none of
 * which has any other use for an account id; threading a security argument
 * through that many presentational components is more forgettable, not less.
 * Reading it inside the hook means no caller can omit it at all (MYK9-429).
 */
export function useExhibitorResults(
  dogId?: string,
  /**
   * False for a reader that only shares the cache, so an open dog page keeps one poll timer and
   * one replica subscription for this costly read however many parts of it show results.
   */
  { refreshWhileOpen = true }: { refreshWhileOpen?: boolean } = {}
) {
  const viewerId = useViewerId();
  const dogsQuery = useDogsQuery();
  const profileQuery = useExhibitorProfile();
  const dogs = dogsQuery.data ?? [];
  const dogIds = dogs
    .map((d: Record<string, unknown>) => d.id as string)
    .filter(id => dogId === undefined || id === dogId);
  const sortedIds = dogIds.slice().sort();
  const sortedIdsKey = sortedIds.join(',');
  // Referentially stable, so the replica subscription is not re-made every render.
  const queryKey = useMemo(
    () => [
      'exhibitor',
      'results',
      viewerScope(viewerId),
      sortedIdsKey ? sortedIdsKey.split(',') : [],
    ],
    [viewerId, sortedIdsKey]
  );
  // MYK9-1361: an open dog page refreshes on a slow jittered timer and when this
  // device's entries replica changes for the dog. The read below is the dog's
  // full career each time: the view has no stable delta key (Phase 4 item 1 of
  // docs/plan-show-day-db-load.md would give one).
  const pollMs = useOpenDogPagePollMs();
  useExhibitorResultsReplicaRefresh(
    queryKey,
    sortedIds,
    refreshWhileOpen && Boolean(dogId) && dogIds.length > 0
  );

  const resultsQuery = useQuery({
    queryKey,
    queryFn: () => fetchExhibitorResults(dogIds),
    enabled: dogIds.length > 0,
    ...cacheStrategies.moderate,
    networkMode: 'online',
    // React Query skips ticks on a hidden tab (refetchIntervalInBackground:
    // false, MYK9-882) and parks them offline (networkMode: 'online'); both are
    // set explicitly. The default refetchOnMount reuses data inside staleTime.
    ...(dogId
      ? {
          staleTime: OPEN_DOG_PAGE_STALE_MS,
          refetchInterval: refreshWhileOpen ? pollMs : false,
          refetchIntervalInBackground: false,
        }
      : {}),
  });
  // A roster that is pending but neither loading nor fetching is either
  // disabled (waiting on the owner profile: still loading) or paused/offline
  // (Retry). Only the profile query's own loading state tells them apart.
  const rosterIdle =
    dogsQuery.isPending && !dogsQuery.isLoading && dogsQuery.fetchStatus !== 'fetching';
  const rosterAwaitingProfile = rosterIdle && profileQuery.isLoading;
  const rosterUnavailable = rosterIdle && !rosterAwaitingProfile;
  const resultsUnavailable =
    dogIds.length > 0 && resultsQuery.isPending && resultsQuery.fetchStatus === 'paused';

  return {
    ...resultsQuery,
    // A disabled result query is idle, not proof that the dog has no scores.
    isLoading: dogsQuery.isLoading || rosterAwaitingProfile || resultsQuery.isLoading,
    isError: dogsQuery.isError || resultsQuery.isError || rosterUnavailable || resultsUnavailable,
    retry: async () => {
      if (dogsQuery.isError || rosterUnavailable) {
        await dogsQuery.refetch();
      } else {
        await resultsQuery.refetch();
      }
    },
  };
}
