import { describe, expect, it } from 'vitest';
import { listedReportEntries } from '../akcReportAccounting';
import { catalogRows } from '../catalogFields';
import { reportRowPredicate } from '../reportEntryPredicates';
import type { ReportEntry } from '../types';

const entry = (id: string, fields: Partial<ReportEntry>): ReportEntry => ({
  id,
  armband: id,
  runOrder: 1,
  callName: id,
  breed: 'Beagle',
  handler: 'Alex Lee',
  registrationNumber: null,
  checkInStatus: 'no-status',
  section: null,
  isScored: false,
  resultText: 'pending',
  searchTimeSeconds: null,
  totalFaults: null,
  finalPlacement: null,
  ...fields,
});

// MYK9-3533 / MYK9-2703: the XML does not list an entry nobody accepted, so no paper list may.
describe('never-accepted entries are left off the lists that match the AKC XML', () => {
  const waiting = ['paid', 'submitted', 'waitlisted'].map(status =>
    entry(status, { entryStatus: status })
  );
  const kept = [
    entry('accepted', { entryStatus: 'confirmed' }),
    entry('checked-in', { entryStatus: 'submitted', checkInStatus: 'checked-in' }),
    entry('scored', { entryStatus: 'paid', resultText: 'qualified', isScored: true }),
  ];
  const rows = [...waiting, ...kept];
  const keptIds = ['accepted', 'checked-in', 'scored'];

  it('drops them from the Results Sheet and Result Catalog rows', () => {
    expect(listedReportEntries(rows).map(row => row.id)).toEqual(keptIds);
    expect(catalogRows(rows).map(row => row.id)).toEqual(keptIds);
  });

  it.each(['results-sheet', 'result-catalog'])('%s has nothing to print for them', reportId => {
    expect(waiting.some(reportRowPredicate(reportId)!)).toBe(false);
  });
});
