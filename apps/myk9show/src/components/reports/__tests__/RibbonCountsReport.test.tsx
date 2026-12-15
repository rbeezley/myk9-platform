import { render } from '@/test/utils/testUtils';
import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { RibbonCountsReport } from '../RibbonCountsReport';
import type { ReportEntry, ReportProps } from '@/lib/reports/types';

function entry(id: string, classId: string, over: Partial<ReportEntry>): ReportEntry {
  return {
    id,
    armband: id,
    runOrder: null,
    callName: id,
    breed: 'Lab',
    handler: 'H',
    registrationNumber: null,
    checkInStatus: 'completed',
    section: null,
    isScored: true,
    resultText: 'qualified',
    searchTimeSeconds: null,
    totalFaults: null,
    finalPlacement: null,
    entryStatus: 'completed',
    classId,
    ...over,
  };
}

const props: ReportProps = {
  showName: 'Spring Trial',
  organization: 'AKC',
  sortOrder: '',
  trial: { date: '2026-04-12', trialNumber: '1', judgeName: 'Judge A' },
  allClasses: [
    {
      id: 'c1',
      trialId: 't1',
      element: 'Buried',
      level: 'Novice',
      section: 'A',
      judgeName: 'Judge A',
    },
    {
      id: 'c2',
      trialId: 't1',
      element: 'Interior',
      level: 'Novice',
      section: null,
      judgeName: 'Judge B',
    },
    {
      id: 'c3',
      trialId: 't1',
      element: 'Exterior',
      level: 'Novice',
      section: null,
      judgeName: 'Judge B',
    },
  ],
  entries: [
    entry('1', 'c1', { finalPlacement: 1 }),
    entry('2', 'c1', { finalPlacement: 2 }),
    entry('3', 'c1', {}),
    entry('4', 'c1', { resultText: 'nq' }),
    entry('5', 'c2', { finalPlacement: 1 }),
    entry('6', 'c2', { resultText: 'absent' }),
  ],
};

describe('RibbonCountsReport', () => {
  it('prints per-class counts, judge totals and the packing total from results', () => {
    render(<RibbonCountsReport {...props} />);

    const buried = screen.getByText('Buried Novice A').closest('tr')!;
    expect(
      within(buried)
        .getAllByRole('cell')
        .map(c => c.textContent)
    ).toEqual(['Buried Novice A', '1', '1', '0', '0', '1', '3']);

    const judgeB = screen.getByText('Judge B total').closest('tr')!;
    expect(
      within(judgeB)
        .getAllByRole('cell')
        .map(c => c.textContent)
    ).toEqual(['Judge B total', '1', '0', '0', '0', '0', '1']);

    const pack = screen.getByText('Ribbons to pack').closest('tr')!;
    expect(
      within(pack)
        .getAllByRole('cell')
        .map(c => c.textContent)
    ).toEqual(['Ribbons to pack', '2', '1', '0', '0', '1', '4']);
  });

  it('lists a class with no results as zeros', () => {
    render(<RibbonCountsReport {...props} />);
    const exterior = screen.getByText('Exterior Novice').closest('tr')!;
    expect(
      within(exterior)
        .getAllByRole('cell')
        .slice(1)
        .map(c => c.textContent)
    ).toEqual(['0', '0', '0', '0', '0', '0']);
  });
});
