import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import type { EntryResult, UserContext } from './types.ts';
import { executeGetClassSummary, executeGetTrialOverview } from './classAndTrialTools.ts';
import { parseAndResolveDate } from './ruleLookup.ts';
import { applyShowScope, type ShowScope } from './showScope.ts';

type SupabaseClient = ReturnType<typeof createClient>;

/**
 * Where both entry tools read results (MYK9-969).
 *
 * `view_authenticated_entry_results`, read with the CALLER's JWT, is the one
 * place the release cascade and results privacy are decided for a signed-in
 * exhibitor. These tools used to read `view_entry_with_results` with the
 * service-role client, which bypassed both: any exhibitor at a show could ask
 * the assistant for another dog's unreleased or private time and placement.
 * Read through the caller, an exhibitor gets exactly what the app shows them,
 * and show staff still get every result.
 */
const ENTRY_RESULTS_VIEW = 'view_authenticated_entry_results';

/** The ENTRY_RESULTS_VIEW columns both entry tools select. */
interface EntryViewRow {
  armband: string | null;
  dog_call_name: string | null;
  handler: string | null;
  entry_status: string;
  result_status: string | null;
  search_time_seconds: string | number | null;
  total_faults: number | null;
  final_placement: number | null;
  is_scored: boolean;
  class_id: string;
}

interface ClassDetail {
  element: string;
  level: string;
  /** Posted and not yet initialled: exactly what the tool descriptions call preliminary. */
  postedNotInitialled: boolean;
}

/**
 * The element and level both entry tools label results with, and MYK9-2709's finality: a posted
 * result is preliminary until the judge initials (`judge_signed_off_at`), and the answer says so.
 */
async function readClassDetails(
  supabase: SupabaseClient,
  classIds: string[]
): Promise<Map<string, ClassDetail>> {
  const classMap = new Map<string, ClassDetail>();
  if (classIds.length === 0) return classMap;
  const { data } = await supabase
    .from('classes')
    .select('id, element, level, results_released_at, judge_signed_off_at')
    .in('id', classIds);
  for (const c of (data ?? []) as {
    id: string;
    element: string;
    level: string;
    results_released_at: string | null;
    judge_signed_off_at: string | null;
  }[]) {
    classMap.set(c.id, {
      element: c.element,
      level: c.level,
      postedNotInitialled: Boolean(c.results_released_at) && !c.judge_signed_off_at,
    });
  }
  return classMap;
}

/**
 * MYK9-2709: a result reads preliminary when its class is posted and the judge has not initialled.
 * Only a row with a result the caller can see carries the mark: an unscored row, or one the view
 * masks because the class is not posted, has nothing to call preliminary. A visible result in a
 * class that could not be read stays preliminary, the safe direction.
 */
function isPreliminaryResult(row: EntryViewRow, classInfo: ClassDetail | undefined): boolean {
  if (!row.is_scored || row.result_status == null) return false;
  return classInfo?.postedNotInitialled ?? true;
}

async function executeGetEntryResults(
  params: {
    element?: string;
    level?: string;
    trial_date?: string;
    armband_number?: string;
    handler_name?: string;
    dog_name?: string;
    result_status?: string;
    top_n?: number;
  },
  supabase: SupabaseClient,
  scope: ShowScope,
  resultsClient: SupabaseClient
): Promise<{ data: EntryResult[]; error?: string }> {
  try {
    let resolvedDate: string | undefined = undefined;
    if (params.trial_date) {
      const parsed = await parseAndResolveDate(
        params.trial_date,
        supabase,
        scope.licenseKey ?? '',
        scope.showId
      );
      if (parsed) {
        resolvedDate = parsed;
      }
    }

    // Step 1: If element, level, or date filter provided, find matching class IDs
    let classIds: string[] | null = null;

    if (params.element || params.level || resolvedDate) {
      // Resolve show_id for class filtering
      let showIdForClasses = scope.showId;
      if (!showIdForClasses && scope.licenseKey) {
        const { data: showData } = await supabase
          .from('shows')
          .select('id')
          .eq('license_key', scope.licenseKey)
          .single();
        showIdForClasses = (showData as { id: string } | null)?.id;
      }

      if (showIdForClasses) {
        let classQuery = supabase
          .from('classes')
          .select('id, element, level, trials!inner(show_id, date)')
          .eq('trials.show_id', showIdForClasses);

        if (params.element) {
          classQuery = classQuery.ilike('element', `%${params.element}%`);
        }
        if (params.level) {
          classQuery = classQuery.ilike('level', `%${params.level}%`);
        }
        if (resolvedDate) {
          classQuery = classQuery.eq('trials.date', resolvedDate);
        }

        const { data: classData, error: classError } = await classQuery;

        if (classError) {
          console.error('Class lookup error:', classError);
          return { data: [], error: classError.message };
        }

        if (!classData || classData.length === 0) {
          return { data: [] };
        }

        classIds = (classData as { id: string }[]).map(c => c.id);
      }
    }

    // Step 2: Query entries.
    //
    // Column names here are the view's, NOT the myK9Q ones this tool was
    // ported from: the view exposes `armband` and `handler`, while
    // `armband_number` and `handler_name` are view_stats_summary aliases.
    // Selecting the wrong ones makes PostgREST fail the whole request with an
    // unknown-column error. The EntryResult output contract keeps the
    // armband_number/handler names, so only the source columns differ.
    let query = resultsClient.from(ENTRY_RESULTS_VIEW).select(
      `
        armband,
        dog_call_name,
        handler,
        entry_status,
        result_status,
        search_time_seconds,
        total_faults,
        final_placement,
        is_scored,
        class_id
      `
    );

    query = applyShowScope(query, scope);

    if (classIds !== null) {
      query = query.in('class_id', classIds);
    }
    if (params.armband_number) {
      query = query.eq('armband', params.armband_number);
    }
    if (params.handler_name) {
      query = query.ilike('handler', `%${params.handler_name}%`);
    }
    if (params.dog_name) {
      query = query.ilike('dog_call_name', `%${params.dog_name}%`);
    }
    if (params.result_status) {
      query = query.eq('result_status', params.result_status);
    }
    if (params.top_n && params.top_n > 0) {
      query = query.not('final_placement', 'is', null).lte('final_placement', params.top_n);
    }

    query = query
      .order('final_placement', { ascending: true, nullsFirst: false })
      .order('search_time_seconds', { ascending: true, nullsFirst: false })
      .limit(30);

    const { data, error } = await query;

    if (error) {
      console.error('Entry results error:', error);
      return { data: [], error: error.message };
    }

    // Step 3: Get class details for the returned entries
    const rows = (data ?? []) as EntryViewRow[];
    const entryClassIds = [...new Set(rows.map(e => e.class_id))];
    const classMap = await readClassDetails(supabase, entryClassIds);

    const transformed = rows.map(row => {
      const classInfo = classMap.get(row.class_id);
      return {
        armband_number: row.armband,
        call_name: row.dog_call_name,
        handler: row.handler,
        entry_status: row.entry_status,
        result_status: row.result_status,
        time: row.search_time_seconds ? Number(row.search_time_seconds) : null,
        faults: row.total_faults,
        placement: row.final_placement,
        is_scored: row.is_scored,
        element: classInfo?.element || null,
        level: classInfo?.level || null,
        preliminary: isPreliminaryResult(row, classInfo),
      };
    }) as EntryResult[];

    return { data: transformed };
  } catch (err) {
    console.error('Entry results exception:', err);
    return { data: [], error: String(err) };
  }
}

async function executeSearchEntries(
  params: { dog_name?: string; handler_name?: string },
  supabase: SupabaseClient,
  scope: ShowScope,
  resultsClient: SupabaseClient
): Promise<{ data: EntryResult[]; error?: string }> {
  try {
    if (!params.dog_name && !params.handler_name) {
      return { data: [], error: 'Must provide dog_name or handler_name' };
    }

    let query = resultsClient.from(ENTRY_RESULTS_VIEW).select(
      `
        armband,
        dog_call_name,
        handler,
        entry_status,
        result_status,
        search_time_seconds,
        total_faults,
        final_placement,
        is_scored,
        class_id
      `
    );

    query = applyShowScope(query, scope);

    if (params.dog_name) {
      query = query.ilike('dog_call_name', `%${params.dog_name}%`);
    }
    if (params.handler_name) {
      query = query.ilike('handler', `%${params.handler_name}%`);
    }

    query = query
      .order('final_placement', { ascending: true, nullsFirst: false })
      .order('search_time_seconds', { ascending: true, nullsFirst: false })
      .limit(30);

    const { data, error } = await query;

    if (error) {
      console.error('Search entries error:', error);
      return { data: [], error: error.message };
    }

    const rows = (data ?? []) as EntryViewRow[];
    const entryClassIds = [...new Set(rows.map(e => e.class_id))];
    const classMap = await readClassDetails(supabase, entryClassIds);

    const transformed = rows.map(row => {
      const classInfo = classMap.get(row.class_id);
      return {
        armband_number: row.armband,
        call_name: row.dog_call_name,
        handler: row.handler,
        entry_status: row.entry_status,
        result_status: row.result_status,
        time: row.search_time_seconds ? Number(row.search_time_seconds) : null,
        faults: row.total_faults,
        placement: row.final_placement,
        is_scored: row.is_scored,
        element: classInfo?.element || null,
        level: classInfo?.level || null,
        preliminary: isPreliminaryResult(row, classInfo),
      };
    }) as EntryResult[];

    return { data: transformed };
  } catch (err) {
    console.error('Search entries exception:', err);
    return { data: [], error: String(err) };
  }
}

export async function executeTool(
  toolName: string,
  toolInput: Record<string, unknown>,
  supabase: SupabaseClient,
  licenseKey: string,
  organizationCode?: string,
  sportCode?: string,
  userContext?: UserContext | null,
  /**
   * The caller's own client (anon key + their Authorization header). The entry
   * tools read results through it so the server's release and privacy rules
   * apply to the person asking (MYK9-969). Absent, they fall back to
   * `supabase`; a service-role client matches no access arm of the view, so
   * that fallback returns no rows rather than every result.
   */
  resultsClient?: SupabaseClient
): Promise<{ result: unknown; error?: string }> {
  void organizationCode;
  void sportCode;

  // Build scope: prefer showId (myK9Show) over licenseKey (myK9Q)
  const scope: ShowScope = {};
  if (userContext?.showId) {
    scope.showId = userContext.showId;
  }
  if (licenseKey) {
    scope.licenseKey = licenseKey;
  }

  switch (toolName) {
    case 'get_class_summary':
      return executeGetClassSummary(
        toolInput as {
          trial_date?: string;
          element?: string;
          level?: string;
          class_status?: string;
        },
        supabase,
        scope,
        resultsClient ?? supabase
      ).then(r => ({ result: r.data, error: r.error }));

    case 'get_entry_results':
      return executeGetEntryResults(
        toolInput as {
          element?: string;
          level?: string;
          trial_date?: string;
          armband_number?: string;
          handler_name?: string;
          dog_name?: string;
          result_status?: string;
          top_n?: number;
        },
        supabase,
        scope,
        resultsClient ?? supabase
      ).then(r => ({ result: r.data, error: r.error }));

    case 'get_trial_overview':
      return executeGetTrialOverview(toolInput as { trial_date?: string }, supabase, scope).then(
        r => ({ result: r.data, error: r.error })
      );

    case 'search_entries':
      return executeSearchEntries(
        toolInput as { dog_name?: string; handler_name?: string },
        supabase,
        scope,
        resultsClient ?? supabase
      ).then(r => ({ result: r.data, error: r.error }));

    default:
      return { result: null, error: `Unknown tool: ${toolName}` };
  }
}
