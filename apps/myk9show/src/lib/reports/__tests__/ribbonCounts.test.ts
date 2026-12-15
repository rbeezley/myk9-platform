import { describe, expect, it } from 'vitest';
import { countRibbons } from '../ribbonCounts';
import { tallyReportEntries } from '../akcReportAccounting';

type Row = Parameters<typeof countRibbons>[0][number];

const row = (over: Partial<Row>): Row => ({
  resultText: 'qualified',
  entryStatus: 'completed',
  checkInStatus: 'completed',
  finalPlacement: null,
  ...over,
});

describe('countRibbons', () => {
  it('counts one placement ribbon per place and Q only for unplaced qualifiers', () => {
    const counts = countRibbons([
      row({ finalPlacement: 1 }),
      row({ finalPlacement: 2 }),
      row({ finalPlacement: 3 }),
      row({ finalPlacement: 4 }),
      row({ finalPlacement: 5 }),
      row({}),
    ]);
    expect(counts.placements).toEqual([1, 1, 1, 1]);
    expect(counts.qualifying).toBe(2);
    expect(counts.total).toBe(6);
  });

  it('gives no ribbon to NQ, absent, excused, withdrawn or unscored dogs', () => {
    const counts = countRibbons([
      row({ resultText: 'nq' }),
      row({ resultText: 'absent' }),
      row({ resultText: 'excused' }),
      row({ resultText: 'disqualified', finalPlacement: 10000 }),
      row({ resultText: 'qualified', entryStatus: 'withdrawn' }),
      row({ resultText: 'pending' }),
      row({ resultText: null }),
    ]);
    expect(counts.total).toBe(0);
  });

  it('accepts the short Q spelling report rows use', () => {
    expect(countRibbons([row({ resultText: 'Q' })]).qualifying).toBe(1);
  });

  it('matches the qualifying tally the Results Sheet footer prints', () => {
    const rows = [
      row({ finalPlacement: 1 }),
      row({ finalPlacement: 2 }),
      row({}),
      row({}),
      row({ resultText: 'nq' }),
      row({ resultText: 'absent' }),
    ];
    const counts = countRibbons(rows);
    expect(counts.total).toBe(tallyReportEntries(rows).numQualifying);
  });
});
