import { describe, expect, it } from 'vitest';
import { reportRegistry, getReportById } from '@/lib/reports/reportRegistry';
import type { DbClass, DbEntry, DbTrial } from '@/types/database-mappings';
import { reportHasNothingToPrint } from '../reportEmptyState';

const trials = [{ id: 't1' }] as unknown as DbTrial[];
const classes = [{ id: 'c1', trial_id: 't1' }] as unknown as DbClass[];
const entry = [{ id: 'e1', class_id: 'c1' }] as unknown as DbEntry[];

const check = (
  reportId: string,
  over: Partial<Parameters<typeof reportHasNothingToPrint>[0]> = {}
) =>
  reportHasNothingToPrint({
    report: getReportById(reportId),
    dataReady: true,
    trialId: 'all',
    classId: 'all',
    trials,
    classes,
    entries: [],
    ...over,
  });

/** Every report on the page with no entry at all, sorted into what is printable and what is not. */
const NOTHING_TO_PRINT = [
  // Registry-neutral: the output is its dogs.
  'check-in-sheet',
  'scoresheet',
  'results-sheet',
  'show-catalog',
  'result-catalog',
  // AKC only, and the preview already said "No entries found" for each.
  'akc-judge-report',
  'akc-scent-work-entry-form',
  'akc-scent-work-transfer-form',
  'judges-certification',
  'trial-chairman-report',
  'trial-secretary-certification',
  'trial-secretary-report',
];
const PRINTS_WITHOUT_ENTRIES = [
  // Own panels.
  'armband-labels',
  'result-labels',
  // A zero count, a flyer, a schedule, a blank form or a setup sheet is still the answer.
  'show-entry-counts',
  'trial-entry-counts',
  'breed-entry-counts',
  'judge-entry-counts',
  'ribbon-counts',
  'show-flyer',
  'judges-schedule',
  'steward-report',
  'judge-supply-checklist',
  'financial-report',
  'waitlist-report',
  'hospitality-plan',
  'ukc-nosework-setup-cheat-sheet',
  'akc-scent-work-setup-cheat-sheet',
  'high-in-trial',
  'asca-high-in-trial',
];

describe('reportHasNothingToPrint (MYK9-3317)', () => {
  it('names the reports with nothing to print for a show with no entries', () => {
    const empty = reportRegistry
      .filter(r => r.enabled && check(r.id))
      .map(r => r.id)
      .sort();
    expect(empty).toEqual([...NOTHING_TO_PRINT].sort());
  });

  it.each(PRINTS_WITHOUT_ENTRIES)('%s still prints with no entries', id => {
    expect(check(id)).toBe(false);
  });

  it('never calls a download-only registry form empty: it has its own notice', () => {
    const pdfOnly = reportRegistry.filter(r => r.pdfOnly);
    expect(pdfOnly.length).toBeGreaterThan(0);
    for (const report of pdfOnly) expect(check(report.id)).toBe(false);
  });

  it.each(NOTHING_TO_PRINT)('%s prints once an entry exists', id => {
    expect(check(id, { entries: entry })).toBe(false);
  });

  it('is not empty while the data is still loading or unavailable', () => {
    expect(check('check-in-sheet', { dataReady: false })).toBe(false);
  });

  it('judges the chosen class, not the whole show', () => {
    const two = [...classes, { id: 'c2', trial_id: 't1' }] as unknown as DbClass[];
    const onC1 = [{ id: 'e1', class_id: 'c1' }] as unknown as DbEntry[];
    expect(
      check('check-in-sheet', { classes: two, entries: onC1, trialId: 't1', classId: 'c1' })
    ).toBe(false);
    expect(
      check('check-in-sheet', { classes: two, entries: onC1, trialId: 't1', classId: 'c2' })
    ).toBe(true);
  });

  it('leaves a per-trial report on a show with no trials to its own notice', () => {
    expect(check('trial-entry-counts', { trials: [], classes: [] })).toBe(false);
    expect(check('steward-report', { trials: [], classes: [] })).toBe(false);
  });
});
