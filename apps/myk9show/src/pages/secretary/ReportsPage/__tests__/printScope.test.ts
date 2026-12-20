import { describe, expect, it } from 'vitest';

import { getReportById } from '@/lib/reports/reportRegistry';
import { describePrintScope } from '../printScope';

const trials = [{ id: 'trial-1', name: 'Trial 1', trial_number: 'Trial 1', date: '2026-04-12' }];
const classes = [
  { id: 'class-1', name: 'Container Novice', element: 'Container', level: 'Novice', section: '' },
];
const base = {
  showName: 'Heartland Classic',
  trialId: 'all',
  classId: 'all',
  dogId: 'all',
  trials,
  classes,
};

describe('describePrintScope (MYK9-3251)', () => {
  it('names the show, trial and classes the preview uses', () => {
    const report = getReportById('check-in-sheet')!;
    expect(describePrintScope({ ...base, report })).toEqual([
      'Heartland Classic',
      'All trials',
      'All classes',
    ]);
    const scoped = describePrintScope({ ...base, report, trialId: 'trial-1', classId: 'class-1' });
    expect(scoped[0]).toBe('Heartland Classic');
    expect(scoped[1]).toMatch(/^Trial 1 · /);
    expect(scoped[2]).toMatch(/Container/);
  });

  it('never calls a pick the options do not hold yet "All" (offline, still loading)', () => {
    const report = { scopes: ['trial' as const, 'class' as const], supportsDogFilter: true };
    expect(
      describePrintScope({
        ...base,
        report,
        trialId: 'trial-9',
        classId: 'class-9',
        dogId: 'dog-9',
        trials: [],
        classes: [],
      })
    ).toEqual(['Heartland Classic', 'Chosen trial', 'Chosen class', 'Chosen dog']);
  });

  it('says the transfer form prints one dog per class when none is picked, not all dogs', () => {
    const report = getReportById('akc-scent-work-transfer-form')!;
    const parts = describePrintScope({ ...base, report });
    expect(parts).toContain('First eligible dog in each class');
    expect(parts).not.toContain('All dogs');
  });

  it('says whole show for a show-only report', () => {
    const report = { scopes: ['show' as const], supportsDogFilter: false };
    expect(describePrintScope({ ...base, report })).toEqual(['Heartland Classic', 'Whole show']);
  });

  it('puts a judge day in place of the trial and class picks', () => {
    const report = getReportById('result-catalog')!;
    expect(describePrintScope({ ...base, report, judgeDayLabel: 'Pat Donovan, Apr 12' })).toContain(
      'Pat Donovan, Apr 12'
    );
  });

  it('names the dog when the report is filtered to one', () => {
    const report = { scopes: ['show' as const], supportsDogFilter: true };
    expect(describePrintScope({ ...base, report, dogId: 'dog-1', dogLabel: 'Willow' })).toEqual([
      'Heartland Classic',
      'Whole show',
      'Willow',
    ]);
  });
});
