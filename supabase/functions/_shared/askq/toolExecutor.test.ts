import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { executeTool } from './toolExecutor.ts';

const repositoryRoot = resolve(import.meta.dirname, '../../../..');
const migrationsDir = resolve(repositoryRoot, 'supabase/migrations');

/**
 * Output columns of the entry tools' results view, read from the LATEST
 * migration that defines it. Since MYK9-969 that is
 * `view_authenticated_entry_results`, read with the caller's own client.
 *
 * Deriving this instead of hard-coding it is the point of the test. These tools
 * were ported from myK9Q and kept querying `armband_number` and `handler_name`
 * -- names that belong to `view_stats_summary`, not this view -- so PostgREST
 * answered every call with an unknown-column error and both entry tools were
 * dead. A hard-coded list would have been copied from the same wrong source.
 */
const ENTRY_RESULTS_VIEW = 'view_authenticated_entry_results';
const ENTRY_RESULTS_VIEW_DEFINITION = new RegExp(
  `CREATE\\s+(OR\\s+REPLACE\\s+)?VIEW\\s+(public\\.)?${ENTRY_RESULTS_VIEW}\\b`,
  'i'
);

function entryResultsViewColumns(): Set<string> {
  const defining = readdirSync(migrationsDir)
    .filter(name => name.endsWith('.sql'))
    .sort()
    .filter(name =>
      ENTRY_RESULTS_VIEW_DEFINITION.test(readFileSync(resolve(migrationsDir, name), 'utf8'))
    );

  expect(defining.length).toBeGreaterThan(0);

  const latest = readFileSync(resolve(migrationsDir, defining[defining.length - 1]), 'utf8');
  const start = latest.search(ENTRY_RESULTS_VIEW_DEFINITION);
  const body = latest.slice(start);
  // The view's own select list is the top-level (unindented) SELECT closed by
  // the top-level FROM entries; a CTE above it may hold its own indented
  // SELECT … FROM public.entries (MYK9-1369's exhibitor_shows).
  const end = body.search(/^FROM\s+(public\.)?entries\b/im);
  const selectList = body.slice(body.slice(0, end).search(/^SELECT\b(?![\s\S]*^SELECT\b)/im), end);

  const columns = new Set<string>();
  for (const line of selectList.split('\n')) {
    const aliased = line.match(/\bas\s+([a-z_][a-z0-9_]*)\s*,?\s*$/i);
    if (aliased) {
      columns.add(aliased[1].toLowerCase());
      continue;
    }
    const qualified = line.match(/^\s*[a-z]+\.([a-z_][a-z0-9_]*)\s*,?\s*$/i);
    if (qualified) {
      columns.add(qualified[1].toLowerCase());
    }
  }
  return columns;
}

interface RecordedQuery {
  table: string;
  selected: string;
  /** Every column name the query filtered, ordered, or embedded on. */
  columns: string[];
}

/**
 * Minimal stand-in for the PostgREST query builder. It records which columns
 * each tool touches so the assertions can compare them against the real view,
 * and it resolves to whatever rows the test supplies for that table.
 */
function fakeSupabase(rowsByTable: Record<string, unknown[]>) {
  const queries: RecordedQuery[] = [];

  const from = (table: string) => {
    const record: RecordedQuery = { table, selected: '', columns: [] };
    queries.push(record);

    const rows = rowsByTable[table] ?? [];
    const result = { data: rows, error: null };

    const builder: Record<string, unknown> = {
      select(columns: string) {
        record.selected = columns;
        return builder;
      },
      eq(column: string) {
        record.columns.push(column);
        return builder;
      },
      ilike(column: string) {
        record.columns.push(column);
        return builder;
      },
      in(column: string) {
        record.columns.push(column);
        return builder;
      },
      lte(column: string) {
        record.columns.push(column);
        return builder;
      },
      not(column: string) {
        record.columns.push(column);
        return builder;
      },
      is(column: string) {
        record.columns.push(column);
        return builder;
      },
      order(column: string) {
        record.columns.push(column);
        return builder;
      },
      limit() {
        return builder;
      },
      single() {
        return Promise.resolve({ data: rows[0] ?? null, error: null });
      },
      then(onFulfilled: (value: typeof result) => unknown) {
        return Promise.resolve(result).then(onFulfilled);
      },
    };
    return builder;
  };

  /** RPC rows are supplied under the key `rpc:<function name>`. */
  const rpc = (name: string, args: Record<string, unknown>) => {
    queries.push({ table: `rpc:${name}`, selected: '', columns: Object.keys(args) });
    return Promise.resolve({ data: rowsByTable[`rpc:${name}`] ?? [], error: null });
  };

  return { client: { from, rpc } as never, queries };
}

/** Column names in a select string, ignoring embedded-resource clauses. */
function selectedColumns(select: string): string[] {
  return select
    .replace(/[a-z_]+!?[a-z]*\([^)]*\)/gi, '')
    .split(',')
    .map(part => part.trim())
    .filter(Boolean);
}

const SHOW_ID = '00000000-0000-0000-0000-0000000000a1';
const userContext = { showId: SHOW_ID } as never;

describe('AskQ entry tools query columns that their results view actually has', () => {
  it.each(['get_entry_results', 'search_entries'])(
    '%s selects and filters only real view columns',
    async toolName => {
      const columns = entryResultsViewColumns();
      // Sanity-check the parser before trusting it as an oracle.
      expect(columns.has('armband')).toBe(true);
      expect(columns.has('handler')).toBe(true);
      expect(columns.has('dog_call_name')).toBe(true);
      expect(columns.has('armband_number')).toBe(false);
      expect(columns.has('handler_name')).toBe(false);

      const { client, queries } = fakeSupabase({ [ENTRY_RESULTS_VIEW]: [] });

      await executeTool(
        toolName,
        { armband_number: '42', handler_name: 'Ann', dog_name: 'Rex', top_n: 3 },
        client,
        '',
        undefined,
        undefined,
        userContext
      );

      const entryQuery = queries.find(q => q.table === ENTRY_RESULTS_VIEW);
      expect(entryQuery).toBeDefined();

      const referenced = [...selectedColumns(entryQuery!.selected), ...entryQuery!.columns];
      expect(referenced.length).toBeGreaterThan(0);

      const missing = referenced.filter(column => !columns.has(column));
      expect(missing).toEqual([]);
    }
  );

  it.each(['get_entry_results', 'search_entries'])(
    '%s maps its output from the real column names',
    async toolName => {
      const { client } = fakeSupabase({
        [ENTRY_RESULTS_VIEW]: [
          {
            armband: '42',
            dog_call_name: 'Rex',
            handler: 'Ann Handler',
            entry_status: 'confirmed',
            result_status: 'qualified',
            search_time_seconds: '31.5',
            total_faults: 0,
            final_placement: 1,
            is_scored: true,
            class_id: 'class-1',
          },
        ],
        classes: [{ id: 'class-1', element: 'Container', level: 'Novice' }],
      });

      const { result } = await executeTool(
        toolName,
        { dog_name: 'Rex' },
        client,
        '',
        undefined,
        undefined,
        userContext
      );

      // The OUTPUT shape is the EntryResult contract and does not change; only
      // the view columns it reads from were wrong.
      expect(result).toEqual([
        {
          armband_number: '42',
          call_name: 'Rex',
          handler: 'Ann Handler',
          entry_status: 'confirmed',
          result_status: 'qualified',
          time: 31.5,
          faults: 0,
          placement: 1,
          is_scored: true,
          element: 'Container',
          level: 'Novice',
          // MYK9-2709: the fixture class is neither posted nor initialled.
          preliminary: true,
        },
      ]);
    }
  );

  // MYK9-2709: a posted result is preliminary until the judge initials.
  it.each([
    [null, false],
    ['2026-08-01T18:00:00Z', true],
  ])('marks a posted result final only once initialled (initials %s)', async (initials, final) => {
    const { client } = fakeSupabase({
      [ENTRY_RESULTS_VIEW]: [
        {
          armband: '42',
          dog_call_name: 'Rex',
          handler: 'Ann Handler',
          entry_status: 'confirmed',
          result_status: 'qualified',
          search_time_seconds: '31.5',
          total_faults: 0,
          final_placement: 1,
          is_scored: true,
          class_id: 'class-1',
        },
      ],
      classes: [
        {
          id: 'class-1',
          element: 'Container',
          level: 'Novice',
          results_released_at: '2026-08-01T17:00:00Z',
          judge_signed_off_at: initials,
        },
      ],
    });

    const { result } = await executeTool(
      'search_entries',
      { dog_name: 'Rex' },
      client,
      '',
      undefined,
      undefined,
      userContext
    );

    expect((result as { preliminary: boolean }[])[0]!.preliminary).toBe(!final);
  });

  // MYK9-2709: staff see an unposted result, and it reads preliminary like any result not yet final.
  it('marks a staff-visible result in a class not yet posted', async () => {
    const { client } = fakeSupabase({
      [ENTRY_RESULTS_VIEW]: [
        {
          armband: '42',
          dog_call_name: 'Rex',
          handler: 'Ann Handler',
          entry_status: 'confirmed',
          result_status: 'qualified',
          search_time_seconds: '31.5',
          total_faults: 0,
          final_placement: 1,
          is_scored: true,
          class_id: 'class-1',
        },
      ],
      classes: [
        {
          id: 'class-1',
          element: 'Container',
          level: 'Novice',
          results_released_at: null,
          judge_signed_off_at: null,
        },
      ],
    });

    const { result } = await executeTool(
      'search_entries',
      { dog_name: 'Rex' },
      client,
      '',
      undefined,
      undefined,
      userContext
    );

    expect((result as { preliminary: boolean }[])[0]!.preliminary).toBe(true);
  });

  it.each([
    ['an unscored entry in a posted class', false, 'pending', '2026-08-01T17:00:00Z'],
    ['a result the view masks because the class is not posted', true, null, null],
  ])('does not mark %s', async (_case, isScored, resultStatus, postedAt) => {
    const { client } = fakeSupabase({
      [ENTRY_RESULTS_VIEW]: [
        {
          armband: '42',
          dog_call_name: 'Rex',
          handler: 'Ann Handler',
          entry_status: 'confirmed',
          result_status: resultStatus,
          search_time_seconds: null,
          total_faults: null,
          final_placement: null,
          is_scored: isScored,
          class_id: 'class-1',
        },
      ],
      classes: [
        {
          id: 'class-1',
          element: 'Container',
          level: 'Novice',
          results_released_at: postedAt,
          judge_signed_off_at: null,
        },
      ],
    });

    const { result } = await executeTool(
      'search_entries',
      { dog_name: 'Rex' },
      client,
      '',
      undefined,
      undefined,
      userContext
    );

    expect((result as { preliminary: boolean }[])[0]!.preliminary).toBe(false);
  });

  it('resolves classes through trials.date, the column trials actually has', async () => {
    const { client, queries } = fakeSupabase({
      classes: [{ id: 'class-1', element: 'Container', level: 'Novice' }],
      [ENTRY_RESULTS_VIEW]: [],
    });

    await executeTool(
      'get_entry_results',
      { element: 'Container' },
      client,
      '',
      undefined,
      undefined,
      userContext
    );

    const classQuery = queries.find(q => q.table === 'classes');
    expect(classQuery).toBeDefined();
    // `trials` stores the date as `date`; `trial_date` is the alias exposed by
    // view_stats_summary and view_myk9q_entries, not a column on the table.
    expect(classQuery!.selected).toContain('trials!inner(show_id, date)');
    expect(classQuery!.selected).not.toContain('trial_date');
    expect(classQuery!.columns).not.toContain('trials.trial_date');
  });

  it('keeps the service-role tenant guard on the entry query', async () => {
    const { client, queries } = fakeSupabase({ [ENTRY_RESULTS_VIEW]: [] });

    await executeTool(
      'search_entries',
      { dog_name: 'Rex' },
      client,
      '',
      undefined,
      undefined,
      userContext
    );

    const entryQuery = queries.find(q => q.table === ENTRY_RESULTS_VIEW);
    expect(entryQuery!.columns).toContain('show_id');
  });

  // MYK9-969: results are read AS THE CALLER, so the server's release and
  // privacy rules apply to whoever is asking. The service-role client must
  // never be the one that reads them when the caller's client is supplied.
  it.each(['get_entry_results', 'search_entries'])(
    '%s reads results through the caller client, never the service client',
    async toolName => {
      const service = fakeSupabase({
        [ENTRY_RESULTS_VIEW]: [{ dog_call_name: 'Leaked', class_id: 'class-1' }],
        classes: [{ id: 'class-1', element: 'Container', level: 'Novice' }],
      });
      const caller = fakeSupabase({ [ENTRY_RESULTS_VIEW]: [] });

      const { result } = await executeTool(
        toolName,
        { dog_name: 'Rex' },
        service.client,
        '',
        undefined,
        undefined,
        userContext,
        caller.client
      );

      expect(caller.queries.map(q => q.table)).toContain(ENTRY_RESULTS_VIEW);
      expect(service.queries.map(q => q.table)).not.toContain(ENTRY_RESULTS_VIEW);
      expect(result).toEqual([]);
    }
  );
});

describe('AskQ class and trial tools query current base-table columns', () => {
  it('builds class summaries from trials, classes, and entries', async () => {
    const { client, queries } = fakeSupabase({
      trials: [
        {
          id: 'trial-1',
          date: '2026-08-01',
          name: 'Saturday Trial',
          trial_number: '1',
          show_id: SHOW_ID,
          shows: { name: 'Summer Show' },
        },
      ],
      classes: [
        {
          id: 'class-1',
          trial_id: 'trial-1',
          element: 'Container',
          level: 'Novice',
          section: 'A',
          status: 'upcoming',
          start_time: '09:30:00',
        },
      ],
      // MYK9-479: classes.judge_name is gone; the judge is the confirmed
      // assignment, read through get_show_judges.
      'rpc:get_show_judges': [
        // A declined assignment on the same class must not name the judge.
        {
          assignment_id: 'ja-0',
          person_id: 'judge-0',
          first_name: 'Declined',
          last_name: 'Judge',
          trial_id: 'trial-1',
          class_id: 'class-1',
          status: 'declined',
        },
        {
          assignment_id: 'ja-1',
          person_id: 'judge-1',
          first_name: 'Ann',
          last_name: 'Judge',
          trial_id: 'trial-1',
          class_id: 'class-1',
          status: 'confirmed',
        },
      ],
      [ENTRY_RESULTS_VIEW]: [
        {
          class_id: 'class-1',
          entry_status: 'confirmed',
          is_scored: true,
          check_in_status: 'completed',
          result_status: 'qualified',
        },
        {
          class_id: 'class-1',
          entry_status: 'confirmed',
          is_scored: true,
          check_in_status: 'checked-in',
          result_status: 'nq',
        },
        {
          class_id: 'class-1',
          entry_status: 'withdrawn',
          is_scored: false,
          check_in_status: 'no-status',
          result_status: 'withdrawn',
        },
        {
          class_id: 'class-1',
          entry_status: 'confirmed',
          is_scored: true,
          check_in_status: 'pulled',
          result_status: 'qualified',
        },
        {
          class_id: 'class-1',
          entry_status: 'cancelled',
          is_scored: true,
          check_in_status: 'no-status',
          result_status: 'qualified',
        },
      ],
    });

    const { result, error } = await executeTool(
      'get_class_summary',
      { trial_date: '2026-08-01', element: 'Container' },
      client,
      '',
      undefined,
      undefined,
      userContext,
      client
    );

    expect(error).toBeUndefined();
    expect(result).toEqual([
      {
        class_id: 'class-1',
        element: 'Container',
        level: 'Novice',
        section: 'A',
        judge_name: 'Ann Judge',
        class_status: 'upcoming',
        total_entries: 2,
        scored_entries: 2,
        checked_in_count: 2,
        qualified_count: 1,
        nq_count: 1,
        trial_date: '2026-08-01',
        trial_name: 'Saturday Trial',
        start_time: '09:30:00',
      },
    ]);

    expect(queries.map(query => query.table)).toEqual([
      'trials',
      'classes',
      'rpc:get_show_judges',
      ENTRY_RESULTS_VIEW,
    ]);
    expect(queries.find(query => query.table === 'classes')!.selected).not.toContain('judge_name');
    expect(queries.find(query => query.table === 'rpc:get_show_judges')!.columns).toEqual([
      'p_show_id',
    ]);
    expect(queries.find(query => query.table === 'trials')!.columns).toContain('show_id');
    expect(queries.find(query => query.table === 'trials')!.columns).toContain('deleted_at');
    expect(queries.find(query => query.table === 'classes')!.columns).toEqual([
      'trial_id',
      'deleted_at',
      'element',
      'start_time',
    ]);
    const entryQuery = queries.find(query => query.table === ENTRY_RESULTS_VIEW)!;
    expect(entryQuery.columns).toContain('deleted_at');
    expect(entryQuery.columns).toContain('show_id');
    expect(selectedColumns(entryQuery.selected).every(c => entryResultsViewColumns().has(c))).toBe(
      true
    );
    expect(queries.map(query => query.table)).not.toContain('view_class_summary');
  });

  it('sorts classes chronologically before applying the result limit', async () => {
    const { client } = fakeSupabase({
      trials: [
        {
          id: 'trial-late',
          date: '2026-08-02',
          name: 'Sunday Trial',
          trial_number: '2',
          show_id: SHOW_ID,
        },
        {
          id: 'trial-early',
          date: '2026-08-01',
          name: 'Saturday Trial',
          trial_number: '1',
          show_id: SHOW_ID,
        },
      ],
      classes: [
        {
          id: 'class-late',
          trial_id: 'trial-late',
          element: 'Container',
          level: 'Novice',
          section: null,
          status: 'upcoming',
          start_time: '09:00:00',
        },
        {
          id: 'class-early',
          trial_id: 'trial-early',
          element: 'Container',
          level: 'Novice',
          section: null,
          status: 'upcoming',
          start_time: '09:00:00',
        },
      ],
      [ENTRY_RESULTS_VIEW]: [],
    });

    const { result } = await executeTool(
      'get_class_summary',
      {},
      client,
      '',
      undefined,
      undefined,
      userContext,
      client
    );

    expect((result as { class_id: string }[]).map(summary => summary.class_id)).toEqual([
      'class-early',
      'class-late',
    ]);
  });

  // MYK9-1156: the Q/NQ aggregate leaked unreleased and private results because
  // it counted `entries` through the service role. It now reads the results
  // view as the caller, which nulls result_status where the caller may not see it.
  it('get_class_summary counts through the caller results view, never entries on the service client', async () => {
    const base = {
      trials: [
        {
          id: 'trial-1',
          date: '2026-08-01',
          name: 'Saturday Trial',
          trial_number: '1',
          show_id: SHOW_ID,
        },
      ],
      classes: [
        {
          id: 'class-1',
          trial_id: 'trial-1',
          element: 'Container',
          level: 'Novice',
          section: null,
          status: 'upcoming',
          start_time: '09:00:00',
        },
      ],
    };
    const row = (result_status: string | null) => ({
      class_id: 'class-1',
      entry_status: 'confirmed',
      is_scored: true,
      check_in_status: 'completed',
      result_status,
    });
    // What the service role would have counted, were it still asked.
    const service = fakeSupabase({
      ...base,
      entries: [row('qualified'), row('qualified'), row('nq')],
    });
    // What the view returns the caller: unreleased results are nulled.
    const caller = fakeSupabase({
      [ENTRY_RESULTS_VIEW]: [row('qualified'), row(null), row(null)],
    });

    const { result } = await executeTool(
      'get_class_summary',
      {},
      service.client,
      '',
      undefined,
      undefined,
      userContext,
      caller.client
    );

    expect(service.queries.map(q => q.table)).not.toContain('entries');
    expect(service.queries.map(q => q.table)).not.toContain(ENTRY_RESULTS_VIEW);
    expect(caller.queries.map(q => q.table)).toEqual([ENTRY_RESULTS_VIEW]);
    expect(result).toMatchObject([
      { total_entries: 3, scored_entries: 3, qualified_count: 1, nq_count: 0 },
    ]);
  });

  it('builds trial overviews from trials and shows', async () => {
    const { client, queries } = fakeSupabase({
      trials: [
        {
          id: 'trial-1',
          date: '2026-08-01',
          name: 'Saturday Trial',
          trial_number: '1',
          show_id: SHOW_ID,
          shows: { name: 'Summer Show' },
        },
      ],
    });

    const { result, error } = await executeTool(
      'get_trial_overview',
      {},
      client,
      '',
      undefined,
      undefined,
      userContext
    );

    expect(error).toBeUndefined();
    expect(result).toEqual([
      {
        trial_id: 'trial-1',
        trial_number: '1',
        trial_date: '2026-08-01',
        trial_name: 'Saturday Trial',
        show_name: 'Summer Show',
      },
    ]);

    const trialQuery = queries.find(query => query.table === 'trials');
    expect(trialQuery).toBeDefined();
    expect(selectedColumns(trialQuery!.selected)).toContain('date');
    expect(selectedColumns(trialQuery!.selected)).toContain('trial_number');
    expect(selectedColumns(trialQuery!.selected)).not.toContain('trial_date');
    expect(selectedColumns(trialQuery!.selected)).not.toContain('competition_type');
    expect(queries.map(query => query.table)).not.toContain('view_trial_summary_normalized');
  });
});
