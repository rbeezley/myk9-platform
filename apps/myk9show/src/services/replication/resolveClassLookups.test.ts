/**
 * MYK9-3244: each enrichment resolver given the class bundle's lookups answers exactly what its
 * own reads answer for the same rows, and makes no request.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Row = Record<string, unknown>;

const { server, calls } = vi.hoisted(() => ({
  server: { tables: {} as Record<string, Row[]>, rpcs: {} as Record<string, Row[]> },
  calls: [] as string[],
}));

function query(table: string) {
  let rows = [...(server.tables[table] ?? [])];
  const value = (row: Row, column: string): unknown =>
    column.split('.').reduce<unknown>((at, part) => (at as Row | undefined)?.[part], row);
  const builder = {
    select: () => builder,
    setHeader: () => builder,
    in: (column: string, values: unknown[]) => {
      rows = rows.filter(row => values.includes(value(row, column)));
      return builder;
    },
    eq: (column: string, expected: unknown) => {
      rows = rows.filter(row => value(row, column) === expected);
      return builder;
    },
    not: (column: string, _op: 'is', _null: null) => {
      rows = rows.filter(row => value(row, column) !== null);
      return builder;
    },
    then: (resolve: (answer: { data: Row[]; error: null }) => unknown) =>
      resolve({ data: rows, error: null }),
  };
  return builder;
}

vi.mock('@/services/database/supabaseClient', () => ({
  supabase: {
    from: (table: string) => {
      calls.push(`from:${table}`);
      return query(table);
    },
    rpc: (name: string, params: { p_show_ids: string[] }) => {
      calls.push(`rpc:${name}`);
      const data = (server.rpcs[name] ?? []).filter(row =>
        params.p_show_ids.includes(row.show_id as string)
      );
      const answer = { data, error: null };
      return {
        setHeader: () => answer,
        then: (resolve: (a: typeof answer) => unknown) => resolve(answer),
      };
    },
  },
}));

vi.mock('@/utils/logger', () => ({ logger: { warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));

import { resolveVisibilityForClassRows } from './resolveClassVisibility';
import { resolveHideCountsForClassRows } from './resolveClassHideCounts';
import { resolveTimeLimitRulesForClassRows } from './resolveClassTimeLimitRules';
import { resolveJudgeNamesForClassRows } from './resolveClassJudgeNames';
import type { ClassLookupRows } from './classLookupRows';

const trials = [
  { id: 'trial-akc', show_id: 'show-1', registry_id: 'AKC' },
  { id: 'trial-ukc', show_id: 'show-1', registry_id: 'UKC' },
  { id: 'trial-2', show_id: 'show-2', registry_id: 'AKC' },
];

const classes = [
  { id: 'c1', trial_id: 'trial-akc', element: 'Interior', level: 'Excellent', section: null },
  { id: 'c2', trial_id: 'trial-akc', element: 'Buried', level: 'Master', section: null },
  { id: 'c3', trial_id: 'trial-ukc', element: 'Interior', level: 'Novice', section: 'A' },
  { id: 'c4', trial_id: 'trial-2', element: 'Container', level: 'Novice', section: null },
];

const rule = (organization: string, element: string, level: string, extra: Row = {}): Row => ({
  element,
  level,
  section: null,
  hide_count_fixed: null,
  hides_known: false,
  max_time_seconds_fixed: null,
  max_time_seconds_min: null,
  max_time_seconds_max: null,
  has_30_second_warning: true,
  hide_count_min: null,
  hide_count_max: null,
  distraction_count_min: null,
  distraction_count_max: null,
  area_count: null,
  has_blank: null,
  timer_mode: null,
  odors: null,
  sport_templates: { organization },
  ...extra,
});

const sportClassRules = [
  rule('AKC', 'Interior', 'Excellent', {
    hide_count_fixed: 3,
    hides_known: true,
    max_time_seconds_fixed: 180,
  }),
  rule('AKC', 'Buried', 'Master', {
    max_time_seconds_min: 120,
    max_time_seconds_max: 240,
    has_30_second_warning: false,
  }),
  rule('AKC', 'Container', 'Novice', {
    hide_count_fixed: 1,
    hides_known: true,
    max_time_seconds_fixed: 120,
  }),
  rule('UKC', 'Interior', 'Novice', { hide_count_fixed: 1, hides_known: true }),
  rule('ASCA', 'Interior', 'Novice', { hide_count_fixed: 9, hides_known: true }),
];

const judges = [
  {
    show_id: 'show-1',
    person_id: 'p1',
    first_name: 'Ann',
    last_name: 'Lee',
    trial_id: null,
    class_id: 'c1',
    status: 'confirmed',
  },
  {
    show_id: 'show-1',
    person_id: 'p2',
    first_name: 'Bo',
    last_name: 'Ng',
    trial_id: null,
    class_id: 'c3',
    status: 'pending',
  },
  {
    show_id: 'show-2',
    person_id: 'p3',
    first_name: 'Cy',
    last_name: null,
    trial_id: null,
    class_id: 'c4',
    status: 'confirmed',
  },
];

const hideCounts = [
  { show_id: 'show-1', class_id: 'c2', num_hides: 4 },
  { show_id: 'show-2', class_id: 'c4', num_hides: null },
];

const visibility = {
  show_visibility_settings: [
    { show_id: 'show-1', self_checkin_enabled: true },
    { show_id: 'show-2', self_checkin_enabled: false },
  ],
  trial_visibility_overrides: [{ trial_id: 'trial-ukc', self_checkin_enabled: false }],
  class_visibility_overrides: [{ class_id: 'c4', self_checkin_enabled: true }],
};

const lookups: ClassLookupRows = {
  trials,
  ...visibility,
  sport_class_rules: sportClassRules as ClassLookupRows['sport_class_rules'],
  judges: judges as unknown as ClassLookupRows['judges'],
  hide_counts: hideCounts.map(({ class_id, num_hides }) => ({ class_id, num_hides })),
  show_ids: ['show-1', 'show-2'],
};

beforeEach(() => {
  calls.length = 0;
  server.tables = { trials, sport_class_rules: sportClassRules, ...visibility };
  server.rpcs = { get_shows_judges: judges, get_shows_class_hide_counts: hideCounts };
});

async function both<T>(run: (withLookups?: ClassLookupRows) => Promise<T>) {
  const read = await run();
  const readCalls = calls.splice(0);
  const bundled = await run(lookups);
  return { read, readCalls, bundled, bundledCalls: calls.splice(0) };
}

describe('class enrichment resolvers with bundle lookups', () => {
  it('visibility matches the per-table reads without a request', async () => {
    const r = await both(l => resolveVisibilityForClassRows(classes, trials, l));
    expect(r.readCalls.length).toBeGreaterThan(0);
    expect(r.bundled).toEqual(r.read);
    expect(r.bundledCalls).toEqual([]);
  });

  it('hide counts match the rules read and the RPC without a request', async () => {
    const r = await both(l =>
      resolveHideCountsForClassRows(classes, undefined, trials, undefined, l)
    );
    expect(r.readCalls).toEqual(
      expect.arrayContaining(['from:sport_class_rules', 'rpc:get_shows_class_hide_counts'])
    );
    expect(r.read.get('c2')).toBe(4);
    expect(r.bundled).toEqual(r.read);
    expect(r.bundledCalls).toEqual([]);
  });

  it('time-limit rules match the rules read without a request', async () => {
    const r = await both(l => resolveTimeLimitRulesForClassRows(classes, trials, true, l));
    expect(r.readCalls).toEqual(['from:sport_class_rules']);
    expect(r.read?.get('c2')?.thirtySecondWarning).toBe(false);
    expect(r.bundled).toEqual(r.read);
    expect(r.bundledCalls).toEqual([]);
  });

  it('judge names match get_shows_judges without a request', async () => {
    const r = await both(l =>
      resolveJudgeNamesForClassRows(classes, undefined, trials, undefined, l)
    );
    expect(r.readCalls).toEqual(['rpc:get_shows_judges']);
    expect(r.read.get('c1')).toEqual({ personId: 'p1', firstName: 'Ann', lastName: 'Lee' });
    expect(r.bundled).toEqual(r.read);
    expect(r.bundledCalls).toEqual([]);
  });
});
