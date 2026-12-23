/**
 * MYK9-3360: a platform qualifying run counts only toward the titles of the
 * registry that sanctioned its trial.
 */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { createTestQueryClient } from '@/test/utils/testUtils';
import type { ExhibitorResult } from '@/hooks/queries/useExhibitorResults';
import type { ManualResult } from '@/types/manual-result-types';
import type { SportTemplateRow, SportTitleRow } from '@/types/sport-template-types';
import { computeTitleProgress, mapExhibitorResultToLeg } from '@/services/titleEngine';
import { useTitleProgress } from './useTitleProgress';

const mocks = vi.hoisted(() => ({
  results: [] as unknown[],
  manual: [] as unknown[],
  templates: [] as unknown[],
  titles: [] as unknown[],
}));
const loaded = <T,>(data: T) => ({ data, isLoading: false, isError: false, refetch: vi.fn() });
vi.mock('@/hooks/queries/useExhibitorResults', () => ({
  useExhibitorResults: () => loaded(mocks.results),
}));
vi.mock('@/hooks/queries/useManualResultsDatabase', () => ({
  useQualifyingManualResultsQuery: () => loaded(mocks.manual),
}));
vi.mock('@/hooks/queries/useSportTemplates', () => ({
  useSportTemplatesQuery: () => loaded(mocks.templates),
  useAllSportTitlesQuery: () => loaded(mocks.titles),
}));

const SPORTS = [
  { organization: 'AKC', sport_code: 'akc-scent-work' },
  { organization: 'UKC', sport_code: 'ukc-nosework' },
  { organization: 'ASCA', sport_code: 'asca-scent-detection' },
];

const templates: SportTemplateRow[] = SPORTS.map(sport => ({
  ...sport,
  id: `tmpl-${sport.organization}`,
  sport_name: sport.sport_code,
  elements: ['Container'],
  levels: ['Novice'],
  section_mode: 'none',
  divisions: [],
  operational_config: {},
  export_config: {},
  is_active: true,
  created_at: '2025-01-01',
  updated_at: '2025-01-01',
}));

const titles: SportTitleRow[] = SPORTS.map(({ organization }) => ({
  id: `title-${organization}`,
  sport_template_id: `tmpl-${organization}`,
  abbreviation: `${organization}-NC`,
  full_name: 'Novice Container',
  title_type: 'element',
  required_legs: 3,
  required_elements: ['Container'],
  prerequisite_title_id: null,
  supersedes_title_ids: [],
  sort_order: 100,
  created_at: '2025-01-01',
  updated_at: '2025-01-01',
}));

function platformRow(id: string, registryId: string | null): ExhibitorResult {
  return {
    id,
    dogId: 'dog-a',
    dogName: 'dog-a',
    dogCallName: 'dog-a',
    showId: 's',
    classId: 'c',
    trialId: 't',
    registryId,
    className: 'Container Novice',
    classLevel: 'Novice',
    classElement: 'Container',
    resultText: 'Q',
    resultStatus: 'qualified',
    searchTimeSeconds: 30,
    totalFaults: 0,
    finalPlacement: 1,
    scoringCompletedAt: '2026-10-01T00:00:00Z',
    showName: 'Show',
    showDate: '2026-10-01',
    resultsReleasedAt: '2026-10-02T00:00:00Z',
  };
}

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={createTestQueryClient()}>{children}</QueryClientProvider>
);

function legCounts() {
  const { result } = renderHook(() => useTitleProgress('dog-a'), { wrapper });
  return Object.fromEntries(
    SPORTS.map(({ organization }) => [
      organization,
      result.current.progressBySport[`tmpl-${organization}`]?.[0]?.earnedLegs,
    ])
  );
}

describe('title progress is per registry (MYK9-3360)', () => {
  beforeEach(() => {
    mocks.templates = templates;
    mocks.titles = titles;
    mocks.results = [];
    mocks.manual = [];
  });

  it.each(['AKC', 'UKC', 'ASCA'])('a Q at a %s trial moves only that registry', registry => {
    mocks.results = [platformRow('r1', registry)];
    expect(legCounts()).toEqual({ AKC: 0, UKC: 0, ASCA: 0, [registry]: 1 });
  });

  it.each([null, '', 'NOPE'])('a run whose registry is %j counts for none', registry => {
    mocks.results = [platformRow('r1', registry)];
    expect(legCounts()).toEqual({ AKC: 0, UKC: 0, ASCA: 0 });
  });

  it('manual results keep counting by their sport template', () => {
    const manual = (id: string, sportTemplateId: string | null) =>
      ({
        id,
        result_status: 'qualified',
        element: 'Container',
        level: 'Novice',
        trial_date: '2026-09-01',
        show_name: 'Away show',
        sport_template_id: sportTemplateId,
      }) as ManualResult;
    mocks.manual = [manual('m1', 'tmpl-UKC'), manual('m2', null)];
    expect(legCounts()).toEqual({ AKC: 1, UKC: 2, ASCA: 1 });
  });
});

// UKC Nosework rulebook Ch. 5 §3 and Ch. 11 §2: element title passes come from different trials.
describe('UKC element titles count one pass per trial (MYK9-3387)', () => {
  beforeEach(() => {
    mocks.templates = templates;
    mocks.titles = titles;
    mocks.results = [];
    mocks.manual = [];
  });

  const run = (id: string, registry: string, trialId: string): ExhibitorResult => ({
    ...platformRow(id, registry),
    trialId,
  });
  const manual = (id: string, showName: string, date = '2026-10-01') =>
    ({
      id,
      result_status: 'qualified',
      element: 'Container',
      level: 'Novice',
      trial_date: date,
      show_name: showName,
      sport_template_id: 'tmpl-UKC',
    }) as ManualResult;

  it('counts two passes from one trial once', () => {
    mocks.results = [run('r1', 'UKC', 't1'), run('r2', 'UKC', 't1')];
    expect(legCounts().UKC).toBe(1);
  });

  it('counts two trials on the same day twice', () => {
    mocks.results = [run('r1', 'UKC', 't1'), run('r2', 'UKC', 't2')];
    expect(legCounts().UKC).toBe(2);
  });

  it.each(['AKC', 'ASCA'])('leaves %s counting every pass', registry => {
    mocks.results = [run('r1', registry, 't1'), run('r2', registry, 't1')];
    expect(legCounts()[registry]).toBe(2);
  });

  it('leaves champion legs from one trial alone: the rule is for element titles', () => {
    const leg = (id: string) =>
      mapExhibitorResultToLeg(run(id, 'UKC', 't1')) as NonNullable<
        ReturnType<typeof mapExhibitorResultToLeg>
      >;
    const champion: SportTitleRow = { ...titles[1], title_type: 'champion' };
    const [progress] = computeTitleProgress([leg('r1'), leg('r2')], [champion], ['Novice'], {
      distinctTrials: true,
    });
    expect(progress?.earnedLegs).toBe(2);
  });

  it('does not count a hand entry that repeats a run scored in myK9', () => {
    mocks.results = [run('r1', 'UKC', 't1')];
    mocks.manual = [manual('m1', '  show ')];
    expect(legCounts().UKC).toBe(1);
  });

  it('counts hand entries for another show or day', () => {
    mocks.results = [run('r1', 'UKC', 't1')];
    mocks.manual = [manual('m1', 'Away show'), manual('m2', 'Show', '2026-10-02')];
    expect(legCounts().UKC).toBe(3);
  });

  it('counts two hand entries from the same day as two trials', () => {
    mocks.manual = [manual('m1', 'Away show'), manual('m2', 'Away show')];
    expect(legCounts().UKC).toBe(2);
  });
});

// The dog's owner reads their result from the view but not an unpublished show's trial or class,
// so the run arrives with no registry (MYK9-3363).
describe('runs the dog owner cannot place under a registry', () => {
  beforeEach(() => {
    mocks.templates = templates;
    mocks.titles = titles;
    mocks.manual = [];
  });

  it('reports posted qualifying runs it could not count', () => {
    mocks.results = [
      platformRow('posted', null),
      { ...platformRow('nq', null), resultStatus: 'nq' },
      { ...platformRow('unposted', null), resultStatus: null, resultsReleasedAt: null },
      platformRow('readable', 'AKC'),
    ];
    const { result } = renderHook(() => useTitleProgress('dog-a'), { wrapper });

    expect(result.current.uncountedCount).toBe(1);
    expect(result.current.unreleasedCount).toBe(1);
  });
});
