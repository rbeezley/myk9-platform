import { describe, expect, it } from 'vitest';
import { catalogEntryState, catalogPlacement, resolveCatalogResult } from './catalogFields';
import { outOfClassMark } from './runSheetEntries';
import type { ReportEntry } from './types';

function entry(fields: Partial<ReportEntry>): ReportEntry {
  return {
    id: 'e1',
    armband: '101',
    runOrder: 1,
    callName: 'Rosie',
    breed: 'Beagle',
    handler: 'Jane',
    registrationNumber: null,
    checkInStatus: null,
    section: null,
    isScored: false,
    resultText: null,
    searchTimeSeconds: null,
    totalFaults: null,
    finalPlacement: null,
    ...fields,
  };
}

// MYK9-2684: the one catalog classifier, and its agreement with the check-in sheet's rule.
const CASES: ReadonlyArray<{
  name: string;
  fields: Partial<ReportEntry>;
  listed: boolean;
  removal: 'withdrawn' | 'absent' | 'pulled' | null;
  code: string;
  placement: string;
}> = [
  {
    name: 'declined',
    fields: { entryStatus: 'withdrawn' },
    listed: false,
    removal: null,
    code: '',
    placement: '',
  },
  {
    name: 'accepted, not yet run',
    fields: { entryStatus: 'confirmed' },
    listed: true,
    removal: null,
    code: '',
    placement: '',
  },
  {
    name: 'qualified and placed',
    fields: { resultText: 'q', finalPlacement: 1 },
    listed: true,
    removal: null,
    code: 'Q',
    placement: '1',
  },
  {
    name: 'pulled at check-in',
    fields: { checkInStatus: 'pulled' },
    listed: true,
    removal: 'pulled',
    code: 'Pulled',
    placement: '',
  },
  {
    name: 'scored then pulled',
    fields: { resultText: 'q', finalPlacement: 1, checkInStatus: 'pulled' },
    listed: true,
    removal: 'pulled',
    code: 'Pulled',
    placement: '',
  },
  {
    name: 'pulled then absent',
    fields: { checkInStatus: 'pulled', resultText: 'absent' },
    listed: true,
    removal: 'absent',
    code: 'ABS',
    placement: '',
  },
  {
    name: 'lifecycle absent',
    fields: { entryStatus: 'absent' },
    listed: true,
    removal: 'absent',
    code: 'ABS',
    placement: '',
  },
  {
    name: 'withdrawn after placing',
    fields: {
      entryStatus: 'withdrawn',
      withdrawalReasonCode: 'in_season',
      finalPlacement: 2,
      resultText: 'q',
    },
    listed: true,
    removal: 'withdrawn',
    code: 'AIS',
    placement: '',
  },
  {
    name: 'withdrawn by result',
    fields: { resultText: 'withdrawn' },
    listed: true,
    removal: 'withdrawn',
    code: 'WD',
    placement: '',
  },
];

describe('catalogEntryState', () => {
  it.each(CASES)('$name', ({ fields, listed, removal, code, placement }) => {
    const row = entry(fields);
    const state = catalogEntryState(row);
    expect(state).toEqual({ listed, removal, competed: listed && removal === null });
    expect(resolveCatalogResult(row)).toBe(code);
    expect(catalogPlacement(row)).toBe(placement);
  });

  it('agrees with the check-in sheet rule on who is withdrawn or pulled', () => {
    for (const { fields } of CASES) {
      const row = entry(fields);
      const state = catalogEntryState(row);
      if (!state.listed) continue;
      const sheet = outOfClassMark({
        entryStatus: row.entryStatus,
        checkInStatus: row.checkInStatus,
        resultText: row.resultText,
      });
      const expected =
        state.removal === 'withdrawn' ? 'Withdrawn' : state.removal === 'pulled' ? 'Pulled' : null;
      expect(sheet).toBe(expected);
    }
  });
});
