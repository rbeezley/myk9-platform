import { describe, expect, it } from 'vitest';

import type { Show } from '@/types/show-types';
import type { DbClass, DbTrial } from '@/types/database-mappings';
import { getReportById } from '@/lib/reports/reportRegistry';

import { buildShowReportProps, buildTrialReportProps } from './reportDataMapping';

/** MYK9-3768: the words a class's name adds reach the report, scoped to its own trial. */
const show = { id: 's1', name: 'Show' } as Show;
const trials = [
  { id: 't1', trial_date: '2026-12-05' },
  { id: 't2', trial_date: '2026-12-06' },
] as unknown as DbTrial[];
const row = (id: string, trial_id: string, name: string) =>
  ({ id, trial_id, name, element: 'Interior', level: 'Advanced' }) as unknown as DbClass;
const classes = [
  row('plain', 't1', 'Interior Advanced'),
  row('prelim', 't1', 'Interior Advanced Preliminary'),
  row('alone', 't2', 'Interior Advanced Preliminary'),
];
const expected = [
  ['plain', ''],
  ['prelim', 'Preliminary'],
  ['alone', ''],
];

describe('report class names', () => {
  it('in the show-scoped props', () => {
    const props = buildShowReportProps({
      report: getReportById('judges-schedule')!,
      show,
      trials,
      classes,
      entries: [],
      trialId: 'all',
      classId: 'all',
      dogId: 'all',
      sortOrder: 'trial-date',
    });
    expect(props.allClasses?.map(c => [c.id, c.nameExtra])).toEqual(expected);
  });

  it('in the per-trial props', () => {
    const props = buildTrialReportProps({
      show,
      trials,
      classes,
      entries: [],
      scope: { kind: 'show', showId: 's1' },
      sortOrder: 'trial-date',
    });
    expect(props.flatMap(p => p.allClasses ?? []).map(c => [c.id, c.nameExtra])).toEqual(expected);
  });
});

describe('report judging time per dog (MYK9-3769)', () => {
  const seconds = (registry_id: string, judging_seconds_per_dog: number | null) =>
    buildTrialReportProps({
      show,
      trials: [{ ...trials[0]!, registry_id } as DbTrial],
      classes: [{ ...classes[0]!, judging_seconds_per_dog } as DbClass],
      entries: [],
      scope: { kind: 'show', showId: 's1' },
      sortOrder: 'trial-date',
    })[0]!.allClasses![0]!.secondsPerDog;

  it('takes the class’s own time, else AKC’s for AKC only', () => {
    expect(seconds('AKC', 75)).toBe(75);
    expect(seconds('AKC', null)).toBeGreaterThan(0);
    expect(seconds('UKC', null)).toBeUndefined();
    expect(seconds('UKC', 75)).toBe(75);
  });
});
