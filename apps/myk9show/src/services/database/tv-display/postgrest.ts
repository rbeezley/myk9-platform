import { isResultFinal } from '@myk9/core';
import { publicSupabase, supabase } from '../supabaseClient';
import { POSTGREST_MAX_ROWS } from '@/services/replication/postgrestMaxRows';
import { fetchPublicEntryCountsByShow, type PublicClassCounts } from '../_shared/entryCounts';
import { fetchJudgeNamesByClass } from '../_shared/judgeNamesByClass';
import { isExpectedEntry } from '@/features/_shared/entryAccounting';
import {
  groupEntriesByClass,
  mapJoinedDog,
  mapShow,
  toNullableNumber,
  TV_ACTIVE_STATUSES,
} from './mappers';
import type {
  TVCompletedClass,
  TVDisplayData,
  TVEntry,
  TVPlacement,
} from '@/pages/TVDisplay/types';

/**
 * Every qualified run in the released classes. One response stops at 1,000 rows,
 * which a multi-trial weekend can pass, so the read is paged (MYK9-3473).
 *
 * Paged by offset, NOT by `id`: the public view hands a private entry a fresh
 * random id on every read (MYK9-969), so an id cursor would count some rows twice
 * and skip others. The order covers every column read, so rows that tie on it are
 * interchangeable and a page boundary cannot change the tally.
 */
async function fetchQualifiedRows(classIds: string[]) {
  const readPage = (from: number) =>
    publicSupabase
      .from('view_public_entry_results')
      .select('class_id, search_time_seconds, entry_status, check_in_status')
      .in('class_id', classIds)
      .eq('result_status', 'qualified')
      .order('class_id')
      .order('search_time_seconds')
      .order('entry_status')
      .order('check_in_status')
      .range(from, from + POSTGREST_MAX_ROWS - 1);

  const rows: NonNullable<Awaited<ReturnType<typeof readPage>>['data']> = [];
  for (;;) {
    const { data, error } = await readPage(rows.length);
    if (error) throw new Error(`Unable to refresh TV qualified: ${error.message}`);
    rows.push(...(data ?? []));
    if ((data?.length ?? 0) < POSTGREST_MAX_ROWS) return rows;
  }
}

/**
 * Canonical entry totals for the board, or null when they cannot be read.
 *
 * The board used to render `classes.total_entries_count`, which no trigger
 * maintains and which is 0 for every class — so a class with three scored dogs
 * published "3 / 0" to a room full of exhibitors (MYK9-65).
 *
 * Null rather than 0 on failure is the point: `TVClassCard` and
 * `TVMobileClassCard` already suppress the counter when the total is null, so a
 * venue screen that cannot reach the database shows nothing instead of a
 * confident, wrong zero.
 */
async function fetchTVEntryCounts(
  showId: string,
  classIds: readonly string[]
): Promise<Map<string, PublicClassCounts> | null> {
  try {
    return await fetchPublicEntryCountsByShow(showId, classIds, 'select_tv_entry_counts');
  } catch {
    return null;
  }
}

/**
 * The running order behind "up next", read independently of the viewer.
 *
 * Read as a plain `entries` select this had the same defect as the totals beside
 * it — and worse, because it is the board's primary content: `entries_select` is
 * scoped to managed/handled/owned rows, so a signed-in exhibitor watching a
 * public screen saw only their own dogs queued. The `dogs` join is part of the
 * same problem, since an embedded relation is read under the viewer's session
 * too. Both moved into `tv_board_entries` (MYK9-65, migration 20260803130000).
 *
 * The RPC's row type is generated from `RETURNS TABLE`, which carries no
 * nullability, so every column arrives typed non-null. The columns really are
 * nullable in `entries`/`dogs`, and `mapRpcEntry` restores that rather than
 * trusting the generated shape.
 */
async function fetchTVBoardEntries(showId: string, classIds: string[]) {
  const { data, error } = await supabase.rpc('tv_board_entries', {
    p_show_id: showId,
    p_class_ids: classIds,
  });

  if (error) return [];
  return data ?? [];
}

type TVBoardEntryRow = Awaited<ReturnType<typeof fetchTVBoardEntries>>[number];

function mapRpcEntry(raw: TVBoardEntryRow): TVEntry {
  const dogName = (raw.dog_name as string | null) ?? null;
  return {
    id: raw.id,
    armband: (raw.armband as string | null) ?? null,
    handler: (raw.handler as string | null) ?? null,
    runOrder: (raw.run_order as number | null) ?? null,
    isInRing: raw.is_in_ring ?? false,
    isScored: raw.is_scored ?? false,
    dog: mapJoinedDog(
      dogName === null
        ? null
        : {
            name: dogName,
            call_name: (raw.dog_call_name as string | null) ?? null,
            image_url: (raw.dog_image_url as string | null) ?? null,
          }
    ),
  };
}

/** Reads the show's judge names; the board and the results can share one read per refresh. */
export type LoadJudgeNames = () => Promise<Map<string, string>>;

export async function getPostgrestTVDisplayData(
  showId: string,
  trialId?: string,
  loadJudgeNames: LoadJudgeNames = () => fetchJudgeNamesByClass(showId)
): Promise<TVDisplayData> {
  // Started before the first await so a refresh's two reads share it. It never rejects.
  const judgeNames = loadJudgeNames();

  const { data: showData, error: showError } = await supabase
    .from('shows')
    .select('id, name, start_date, end_date')
    .eq('id', showId)
    .maybeSingle();

  if (showError) throw new Error(`Unable to load TV show: ${showError.message}`);
  if (!showData) return { show: null, classes: [] };

  let classQuery = supabase
    .from('classes')
    .select(
      'id, version, name, element, level, status, scored_count, start_time, trials!inner(show_id, trial_date:date, trial_number)'
    )
    .eq('trials.show_id', showId)
    .in('status', [...TV_ACTIVE_STATUSES]);

  if (trialId) classQuery = classQuery.eq('trial_id', trialId);

  const { data: classData, error: classError } = await classQuery;
  if (classError) {
    throw new Error(`Unable to refresh TV classes: ${classError.message}`);
  }
  if (!classData || classData.length === 0) {
    return { show: mapShow(showData), classes: [] };
  }

  const classIds = classData.map(c => c.id);
  // Withdrawn entries must not ride the running order, or the board's own list
  // disagrees with the total counted beside it — the RPC applies that filter,
  // and the same show predicate, server-side.
  const [entryData, entryCounts, judgeNamesByClass] = await Promise.all([
    fetchTVBoardEntries(showId, classIds),
    fetchTVEntryCounts(showId, classIds),
    judgeNames,
  ]);

  const classIdByEntryId = new Map<string, string>(
    entryData
      .filter(
        (entry): entry is typeof entry & { class_id: string } => typeof entry.class_id === 'string'
      )
      .map(entry => [entry.id, entry.class_id])
  );
  const entriesByClass = groupEntriesByClass(entryData.map(mapRpcEntry), classIdByEntryId);

  return {
    show: mapShow(showData),
    classes: classData.map(c => {
      const trial = c.trials as unknown as {
        trial_date: string | null;
        trial_number: string | number | null;
      } | null;
      return {
        id: c.id,
        version: c.version,
        name: c.name,
        element: c.element,
        level: c.level,
        status: c.status,
        judgeName: judgeNamesByClass.get(c.id) ?? null,
        totalEntries: entryCounts?.get(c.id)?.total ?? null,
        // Numerator and denominator come from the same RPC row, so the board
        // cannot render an impossible ratio. classes.scored_count is only the
        // fallback when the RPC is unreachable — and the card suppresses the
        // whole counter in that case, because totalEntries is null (MYK9-65).
        scoredCount: entryCounts?.get(c.id)?.scored ?? c.scored_count,
        startTime: c.start_time,
        trialDate: trial?.trial_date ?? null,
        trialNumber: toNullableNumber(trial?.trial_number),
        entries: entriesByClass.get(c.id) ?? [],
      };
    }),
  };
}

export async function getPostgrestTVDisplayResults(
  showId: string,
  trialId?: string,
  loadJudgeNames: LoadJudgeNames = () => fetchJudgeNamesByClass(showId)
): Promise<TVCompletedClass[]> {
  const judgeNames = loadJudgeNames();

  let classQuery = supabase
    .from('classes')
    .select(
      'id, version, name, element, level, results_released_at, judge_signed_off_at, trials!inner(show_id)'
    )
    .eq('trials.show_id', showId)
    .eq('is_scoring_finalized', true);

  if (trialId) classQuery = classQuery.eq('trial_id', trialId);

  const { data: classData, error: classError } = await classQuery;
  if (classError) {
    throw new Error(`Unable to refresh TV results: ${classError.message}`);
  }
  if (!classData || classData.length === 0) return [];

  const classIds = classData.map(c => c.id);
  const [entryCounts, judgeNamesByClass] = await Promise.all([
    fetchTVEntryCounts(showId, classIds),
    judgeNames,
  ]);
  // INTENT: The TV display is a public surface. Read results through
  // view_public_entry_results so the release gate and the result-visibility
  // cascade are enforced by the database — a class whose results have not been
  // released yields no rows at all (MYK9-466, MYK9-552), and within a released
  // class withheld placements/times/quals arrive NULL and are naturally
  // filtered out below.
  // INTENT (MYK9-969): read as ANON, never with the signed-in session. The venue
  // screen is often left signed in as the secretary or as an exhibitor, and the
  // public view exempts an entry's own people from results privacy — the room
  // must get the public answer whoever is signed in on the TV.
  const { data: placementRows, error: placementError } = await publicSupabase
    .from('view_public_entry_results')
    .select(
      'id, class_id, armband, handler, final_placement, search_time_seconds, total_score, result_status, entry_status, check_in_status, dog_name, dog_call_name, dog_image_url'
    )
    .in('class_id', classIds)
    .gte('final_placement', 1)
    .lte('final_placement', 4)
    .order('final_placement', { ascending: true });
  if (placementError) {
    throw new Error(`Unable to refresh TV placements: ${placementError.message}`);
  }

  const qualifiedRows = await fetchQualifiedRows(classIds);

  // An entry that was scored and only later withdrawn, scratched or pulled is
  // excluded from `entry_count` by tv_class_entry_counts, so it must drop out of
  // the placements and qualified tally too — otherwise the overlay reports
  // "1 entries • 1 qualified" about a dog that is no longer in the show.
  //
  // Filtered here with the canonical `isExpectedEntry` rather than as PostgREST
  // predicates: these columns are free text, so a filter written in query syntax
  // would be a fourth copy of the rule with its own casing and null handling.
  // One rule, one implementation — that is the whole point of entryAccounting.
  // The view returns these columns as `string | null`; EntryAccountingFields
  // declares them `string | undefined`. Adapt explicitly rather than casting —
  // a cast here would silently pass `null` into `normalized()` if the shared
  // interface ever tightened.
  const isActiveResultRow = (row: {
    entry_status: string | null;
    check_in_status: string | null;
  }) =>
    isExpectedEntry({
      entry_status: row.entry_status ?? undefined,
      check_in_status: row.check_in_status ?? undefined,
    });

  const placementData = (placementRows ?? []).filter(isActiveResultRow);
  const qualifiedData = qualifiedRows.filter(isActiveResultRow);

  const placementsByClass = new Map<string, TVPlacement[]>();
  for (const p of placementData) {
    const classId = p.class_id as string;
    const group = placementsByClass.get(classId) ?? [];
    group.push({
      placement: p.final_placement!,
      armband: p.armband,
      handler: p.handler,
      searchTime: p.search_time_seconds,
      totalScore: p.total_score,
      dog: mapJoinedDog({
        name: p.dog_name as string,
        call_name: (p.dog_call_name as string | null) ?? null,
        image_url: (p.dog_image_url as string | null) ?? null,
      }),
    });
    placementsByClass.set(classId, group);
  }

  // The qualified COUNT comes from result_status, which the public view keeps
  // even for a private entry, so it stays exact. The FASTEST time does not: a
  // private entry's time arrives NULL (MYK9-969), and the minimum of the rest
  // would announce a wrong "fastest" whenever the true fastest dog is private.
  // A class with ANY qualified time withheld gets no fastest time at all.
  const qualifiedByClass = new Map<
    string,
    { count: number; fastest: number | null; timeWithheld: boolean }
  >();
  for (const q of qualifiedData) {
    const classId = q.class_id as string;
    const current = qualifiedByClass.get(classId) ?? {
      count: 0,
      fastest: null,
      timeWithheld: false,
    };
    current.count++;
    if (q.search_time_seconds == null) {
      current.timeWithheld = true;
    } else {
      current.fastest =
        current.fastest == null
          ? q.search_time_seconds
          : Math.min(current.fastest, q.search_time_seconds);
    }
    qualifiedByClass.set(classId, current);
  }

  return classData.map(c => {
    const stats = qualifiedByClass.get(c.id);
    return {
      id: c.id,
      version: c.version,
      name: c.name,
      element: c.element,
      level: c.level,
      judgeName: judgeNamesByClass.get(c.id) ?? null,
      totalEntries: entryCounts?.get(c.id)?.total ?? null,
      qualifiedCount: stats?.count ?? 0,
      fastestTime: stats && !stats.timeWithheld ? stats.fastest : null,
      isPreliminary: !isResultFinal(c.results_released_at, c.judge_signed_off_at),
      placements: placementsByClass.get(c.id) ?? [],
    };
  });
}
