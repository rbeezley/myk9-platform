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
