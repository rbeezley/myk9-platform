/**
 * MYK9-3567: an entry withdrawn or pulled before anyone accepted it is left off the AKC and UKC
 * reports and is not billed. An accepted entry withdrawn or pulled still counts.
 */
import { describe, expect, it } from 'vitest';
import { countUKCNoseworkEntries } from '@/features/organization-forms/ukcNoseworkTrialReport';
import {
  entriesAtClosing,
  resolveAKCTrialSecretaryReportPolicy,
} from '@/features/organization-forms/akcTrialSecretaryReportPolicy';
import { entryGetsResultLabel } from '@/lib/labels/resultLabelData';
import { listedReportEntries, tallyReportEntries } from '../akcReportAccounting';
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
  resultText: null,
  searchTimeSeconds: null,
  totalFaults: null,
  finalPlacement: null,
  ...fields,
});

const early = (['withdrawn', 'scratched'] as const).map(entryStatus =>
  entry(`early-${entryStatus}`, { entryStatus, leftBeforeAcceptance: true })
);
const accepted = [
  entry('ran', { entryStatus: 'confirmed', isScored: true, resultText: 'qualified' }),
  entry('withdrawn', { entryStatus: 'withdrawn' }),
  entry('scratched', { entryStatus: 'scratched', leftBeforeAcceptance: false }),
];
const rows = [...early, ...accepted];
const acceptedIds = accepted.map(row => row.id);

describe('entries withdrawn before they were accepted (MYK9-3567)', () => {
  it('are not billed on the AKC Trial Secretary Report', () => {
    expect(entriesAtClosing(rows).map(row => row.id)).toEqual(acceptedIds);
    expect(resolveAKCTrialSecretaryReportPolicy('2027-06-12', rows)).toMatchObject({
      ok: true,
      totalEntries: 3,
      paidRuns: 3,
      formattedTotal: '16.50',
    });
  });

  it('are not counted on the UKC Trial Report', () => {
    expect(countUKCNoseworkEntries(rows)).toEqual({
      dayOfShowEntries: 0,
      onlineEntries: 0,
      preEntries: 3,
      totalEntries: 3,
    });
  });

  it('are neither entries nor withdrawals on the certification page', () => {
    expect(tallyReportEntries(rows)).toEqual(tallyReportEntries(accepted));
    expect(tallyReportEntries(rows)).toMatchObject({ numEntries: 1, numWithdrawals: 2 });
  });

  it('are left off the lists that match the AKC XML', () => {
    expect(listedReportEntries(rows).map(row => row.id)).toEqual(acceptedIds);
    expect(catalogRows(rows).map(row => row.id)).toEqual(acceptedIds);
  });

  it('give the Print button nothing to print', () => {
    const predicate = reportRowPredicate('trial-secretary-report')!;
    expect(early.some(predicate)).toBe(false);
    expect(accepted.every(predicate)).toBe(true);
  });

  it('stay on the reports when the judge recorded a result', () => {
    const scored = { ...early[0]!, resultText: 'qualified', isScored: true };
    expect(entriesAtClosing([scored])).toEqual([scored]);
  });

  it('count again once the entry is back in, even if a device still holds the old flag', () => {
    const back = entry('back', { entryStatus: 'confirmed', leftBeforeAcceptance: true });
    expect(entriesAtClosing([back])).toEqual([back]);
  });

  it('still get no result label', () => {
    expect(early.some(entryGetsResultLabel)).toBe(false);
  });
});
