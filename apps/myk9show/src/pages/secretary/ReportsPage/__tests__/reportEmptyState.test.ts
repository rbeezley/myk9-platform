import { describe, expect, it } from 'vitest';
import { reportRegistry, getReportById } from '@/lib/reports/reportRegistry';
import type { DbClass, DbEntry, DbTrial } from '@/types/database-mappings';
import { reportHasNothingToPrint, reportNothingToPrintReason } from '../reportEmptyState';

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
  // Rows are built from the entries, so no entry means a header and "Total: 0" only.
  'show-entry-counts',
  'trial-entry-counts',
  'breed-entry-counts',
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
  // Rows come from the classes or the schedule, or it is a flyer, a blank form or a setup sheet.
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

  // Each report's own row predicate decides: true = Print off (nothing to list).
  const ROW_STATES: Array<[string, Record<string, unknown>]> = [
    ['withdrawn', { entry_status: 'withdrawn' }],
    ['pulled', { check_in_status: 'pulled' }],
    ['scratched', { entry_status: 'scratched' }],
    ['absent', { result_status: 'absent' }],
    ['moved', { entry_status: 'moved' }],
  ];
  const rowOf = (fields: Record<string, unknown>) =>
    [{ id: 'e1', class_id: 'c1', ...fields }] as unknown as DbEntry[];

  // The check-in sheet and the results sheet list withdrawn, pulled and absent dogs with a label.
  it.each(['check-in-sheet', 'results-sheet', 'result-catalog'])(
    '%s still prints when every dog is withdrawn, pulled or absent',
    id => {
      for (const [label, fields] of ROW_STATES.filter(([l]) => l !== 'moved')) {
        expect(check(id, { entries: rowOf(fields) }), label).toBe(false);
      }
    }
  );

  it('leaves the moved-from half of a move-up off every list', () => {
    for (const id of ['check-in-sheet', 'results-sheet', 'result-catalog']) {
      expect(check(id, { entries: rowOf({ entry_status: 'moved' }) }), id).toBe(true);
    }
  });

  // The score sheet, the catalog, the counts and the entry forms list live dogs only.
  it.each([
    'show-catalog',
    'show-entry-counts',
    'trial-entry-counts',
    'breed-entry-counts',
    'akc-scent-work-entry-form',
    'akc-scent-work-transfer-form',
  ])('%s has nothing to print when every dog is withdrawn, pulled, scratched or moved', id => {
    for (const [label, fields] of ROW_STATES.filter(([l]) => l !== 'absent')) {
      expect(check(id, { entries: rowOf(fields) }), `${id} ${label}`).toBe(true);
    }
  });

  // The score sheet prints a page for a class that lists dogs but runs none.
  it('keeps the score sheet printable when the dogs are only paid, waitlisted or withdrawn', () => {
    for (const fields of [
      { entry_status: 'paid' },
      { entry_status: 'waitlisted' },
      { entry_status: 'submitted' },
      { entry_status: 'withdrawn' },
      { check_in_status: 'pulled' },
    ]) {
      expect(check('scoresheet', { entries: rowOf(fields) }), JSON.stringify(fields)).toBe(false);
    }
    expect(check('scoresheet', { entries: rowOf({ entry_status: 'moved' }) })).toBe(true);
  });

  it('judges only the chosen dog on a report with a Dog filter', () => {
    const two = [
      { id: 'e1', class_id: 'c1', dog_id: 'd1', entry_status: 'confirmed' },
      { id: 'e2', class_id: 'c1', dog_id: 'd2', entry_status: 'withdrawn' },
    ] as unknown as DbEntry[];
    const id = 'akc-scent-work-transfer-form';
    expect(getReportById(id)?.supportsDogFilter).toBe(true);
    expect(check(id, { entries: two, dogId: 'all' })).toBe(false);
    expect(check(id, { entries: two, dogId: 'd1' })).toBe(false);
    expect(check(id, { entries: two, dogId: 'd2' })).toBe(true);
  });

  it('says the dog has no entry when the Dog filter names a dog outside the selection', () => {
    const two = [
      { id: 'e1', class_id: 'c1', dog_id: 'd1', entry_status: 'confirmed' },
      { id: 'e2', class_id: 'c1', dog_id: 'd2', entry_status: 'withdrawn' },
    ] as unknown as DbEntry[];
    const reason = (dogId: string) =>
      reportNothingToPrintReason({
        report: getReportById('akc-scent-work-transfer-form'),
        dataReady: true,
        trialId: 'all',
        classId: 'all',
        trials,
        classes,
        entries: two,
        dogId,
      });
    expect(reason('no-such-dog')).toBe('dog-not-in-selection');
    expect(reason('d2')).toBe('all-set-aside');
    expect(reason('d1')).toBeNull();
  });

  it('counts an all-withdrawn trial as entries for the AKC Trial Secretary Report', () => {
    expect(check('trial-secretary-report', { entries: rowOf({ entry_status: 'withdrawn' }) })).toBe(
      false
    );
    expect(check('trial-secretary-report', { entries: rowOf({ entry_status: 'moved' }) })).toBe(
      true
    );
  });

  it('says why: no entries at all, or every dog set aside', () => {
    const reason = (entries: DbEntry[]) =>
      reportNothingToPrintReason({
        report: getReportById('show-catalog'),
        dataReady: true,
        trialId: 'all',
        classId: 'all',
        trials,
        classes,
        entries,
      });
    expect(reason([])).toBe('no-entries');
    expect(reason(rowOf({ entry_status: 'withdrawn' }))).toBe('all-set-aside');
    expect(reason(rowOf({}))).toBeNull();
  });

  it('prints a live entry beside a withdrawn one', () => {
    const mixed = [
      { id: 'e1', class_id: 'c1', entry_status: 'withdrawn' },
      { id: 'e2', class_id: 'c1', entry_status: 'confirmed' },
    ] as unknown as DbEntry[];
    expect(check('check-in-sheet', { entries: mixed })).toBe(false);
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
