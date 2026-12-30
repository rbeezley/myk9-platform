import { describe, expect, it } from 'vitest';

import type { DbClass, DbTrial } from '@/types/database-mappings';
import type { ReportDbEntry } from '@/lib/reports/types';

import { mapScopedReportEntries } from './reportDataMapping';

/** MYK9-3811: a dog whose breed is only on a registration still prints it. */
const trials = [{ id: 't1', registry_id: 'AKC' }] as unknown as DbTrial[];
const classes = [{ id: 'c1', trial_id: 't1' }] as unknown as DbClass[];

const printedBreed = (typed: string | null, registrations: [string, string | null][]) => {
  const entry = {
    id: 'e1',
    class_id: 'c1',
    dog: {
      call_name: 'Fig',
      breed: typed,
      registrations: registrations.map(([organization, breed], index) => ({
        id: `r${index}`,
        organization,
        breed,
      })),
    },
  } as unknown as ReportDbEntry;
  return mapScopedReportEntries([entry], trials, classes, { kind: 'class', classId: 'c1' } as never)
    .map(e => e.breed)
    .join();
};

describe('report breed', () => {
  it('comes from the AKC registration when the dog has none typed', () => {
    expect(printedBreed('', [['AKC (American Kennel Club)', 'Australian Shepherd']])).toBe(
      'Australian Shepherd'
    );
  });

  it("prefers the trial registry's registration over the typed breed", () => {
    expect(
      printedBreed('Mixed', [
        ['UKC', 'Cur'],
        ['AKC', 'Australian Shepherd'],
      ])
    ).toBe('Australian Shepherd');
  });

  it("falls back to the typed breed when the registry's breed is blank", () => {
    expect(
      printedBreed('Aussie', [
        ['AKC', ' '],
        ['UKC', 'Cur'],
      ])
    ).toBe('Aussie');
  });

  it("never borrows another registry's breed", () => {
    expect(
      printedBreed(null, [
        ['AKC', null],
        ['UKC', 'Cur'],
      ])
    ).toBe('');
  });

  it('treats a stored "Unknown" as no breed', () => {
    expect(printedBreed('Aussie', [['AKC', 'Unknown']])).toBe('Aussie');
    expect(printedBreed(' unknown ', [['AKC', null]])).toBe('');
  });

  it('stays blank when no breed is recorded anywhere', () => {
    expect(printedBreed(' ', [['AKC', null]])).toBe('');
  });
});
