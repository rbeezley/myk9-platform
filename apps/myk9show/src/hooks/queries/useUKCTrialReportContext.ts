import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { cacheStrategies, queryKeys } from '@/lib/queryClient';
import type { UKCTrialReportContext } from '@/lib/reports/types';
import { venueCityState } from '@/lib/reports/venueCityState';
import type { ShowJudgeAssignment } from '@/types/judge-types';
import { resolveTrialOfficials } from './useTrialOfficials';

/**
 * MYK9-828, MYK9-3829: what the UKC forms print beyond the replicated show data. The judge's
 * books and score sheets take the club number and judge numbers; the UKC Trial Report's Event Chairperson / Event Secretary blocks,
 * and its City/State/Club ID fields, are not on `ReportProps.trial` or `Show`
 * — they need a show/club/officials/people read of their own. This is
 * online-only (like `useEntryFormData`'s secretary read): a failed or offline
 * read leaves these fields blank on the printed form rather than the whole
 * report failing.
 */

type ReportJudge = Pick<ShowJudgeAssignment, 'judgeId' | 'judgeName'>;

/** UKC judge numbers by name; a name two numbers answer to is left out rather than guessed. */
async function readJudgeNumbers(judges: readonly ReportJudge[]): Promise<Record<string, string>> {
  const read = await supabase
    .from('judge_qualifications')
    .select('person_id, judge_number')
    .eq('organization', 'UKC')
    .in(
      'person_id',
      judges.map(judge => judge.judgeId)
    );
  if (read.error) throw read.error;

  const rows = (read.data ?? []) as Array<{ person_id: string; judge_number: string | null }>;
  const byName = new Map<string, Set<string>>();
  for (const judge of judges) {
    const numbers = byName.get(judge.judgeName.trim()) ?? new Set<string>();
    const number = rows.find(r => r.person_id === judge.judgeId && r.judge_number?.trim());
    numbers.add(number?.judge_number?.trim() ?? '');
    byName.set(judge.judgeName.trim(), numbers);
  }
  return Object.fromEntries(
    [...byName].flatMap(([name, numbers]) => {
      const [only] = numbers;
      return numbers.size === 1 && only ? [[name, only]] : [];
    })
  );
}

async function fetchUKCTrialReportContext(
  showId: string,
  withOfficials: boolean
): Promise<UKCTrialReportContext> {
  const [showRead, officialsRead] = await Promise.all([
    supabase.from('shows').select('city, state, location, club_id').eq('id', showId).maybeSingle(),
    // Officials' addresses and phones are read only for the form that prints them.
    withOfficials ? supabase.rpc('get_show_officials', { p_show_id: showId }) : null,
  ]);
  // MYK9-828 review: supabase-js reports a network/RLS/RPC failure as
  // `{error}`, not a throw. Left unchecked, a transient failure resolves as a
  // "successful" all-blank context, React Query never retries it, and
  // `cacheStrategies.moderate` serves that blank result as fresh for 5
  // minutes — the exact "valid, empty form read as fact" failure
  // `useEntryFormData`'s `throwIfUnread` exists to prevent.
  if (showRead.error) throw showRead.error;
  if (officialsRead?.error) throw officialsRead.error;

  const clubId = (showRead.data as { club_id: string | null } | null)?.club_id ?? null;
  let clubNumber: string | null = null;
  if (clubId) {
    // MYK9-1235: the UKC form prints the club's UKC number specifically.
    const clubRead = await supabase
      .from('club_registry_numbers')
      .select('number')
      .eq('club_id', clubId)
      .eq('organization', 'UKC')
      .maybeSingle();
    if (clubRead.error) throw clubRead.error;
    clubNumber = (clubRead.data as { number: string } | null)?.number ?? null;
  }

  const officials = officialsRead
    ? await resolveTrialOfficials(officialsRead.data)
    : { chairperson: null, secretary: null };

  const venue = showRead.data as {
    city: string | null;
    state: string | null;
    location: string | null;
  } | null;
  // MYK9-3835: both from the stored columns, or both read off the Location; never one of each.
  const cityState = venue?.city || venue?.state ? venue : venueCityState(venue?.location);

  return {
    venueCity: cityState?.city ?? null,
    venueState: cityState?.state ?? null,
    clubNumber,
    ...officials,
  };
}

export function useUKCTrialReportContext(
  showId: string | undefined,
  enabled: boolean,
  { withOfficials = true }: { withOfficials?: boolean } = {}
): UseQueryResult<UKCTrialReportContext> {
  return useQuery({
    queryKey: [...queryKeys.showOfficialsReports(showId ?? ''), 'ukc', withOfficials],
    queryFn: () => fetchUKCTrialReportContext(showId!, withOfficials),
    enabled: Boolean(showId) && enabled,
    ...cacheStrategies.moderate,
  });
}

/** Read on its own, so a failure here never blanks what another form reads (MYK9-3829). */
export function useUKCJudgeNumbers(
  judges: readonly ReportJudge[] | undefined,
  enabled: boolean
): UseQueryResult<Record<string, string>> {
  const wanted = judges ?? [];
  return useQuery({
    // Keyed by name too: the numbers are returned by name.
    queryKey: ['ukc-judge-numbers', wanted.map(j => [j.judgeId, j.judgeName])],
    queryFn: () => readJudgeNumbers(wanted),
    enabled: enabled && wanted.length > 0,
    ...cacheStrategies.moderate,
  });
}
