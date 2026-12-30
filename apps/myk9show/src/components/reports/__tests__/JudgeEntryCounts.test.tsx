import { render, screen } from '@/test/utils/testUtils';
import { JudgeEntryCounts } from '../JudgeEntryCounts';
import type { ReportProps } from '@/lib/reports/types';

const baseProps: ReportProps = {
  showName: 'Spring Scent Trial 2026',
  organization: 'AKC',
  sortOrder: 'standard',
  entries: [
    {
      id: 'e1',
      armband: '101',
      runOrder: 1,
      callName: 'Buddy',
      breed: 'Lab',
      handler: 'Jane',
      registrationNumber: null,
      checkInStatus: null,
      section: null,
      isScored: false,
      resultText: null,
      searchTimeSeconds: null,
      totalFaults: null,
      finalPlacement: null,
      classId: 'c1',
    },
    {
      id: 'e2',
      armband: '102',
      runOrder: 2,
      callName: 'Rex',
      breed: 'Beagle',
      handler: 'Bob',
      registrationNumber: null,
      checkInStatus: null,
      section: null,
      isScored: false,
      resultText: null,
      searchTimeSeconds: null,
      totalFaults: null,
      finalPlacement: null,
      classId: 'c1',
    },
    {
      id: 'e3',
      armband: '103',
      runOrder: 3,
      callName: 'Max',
      breed: 'GSD',
      handler: 'Carlos',
      registrationNumber: null,
      checkInStatus: null,
      section: null,
      isScored: false,
      resultText: null,
      searchTimeSeconds: null,
      totalFaults: null,
      finalPlacement: null,
      classId: 'c2',
    },
  ],
  allClasses: [
    {
      id: 'c1',
      trialId: 't1',
      secondsPerDog: 100,
      element: 'Container',
      level: 'Novice',
      judgeName: 'Dr. Smith',
    },
    {
      id: 'c2',
      trialId: 't1',
      secondsPerDog: 130,
      element: 'Interior',
      level: 'Advanced',
      judgeName: 'Alice Brown',
    },
    {
      id: 'c3',
      trialId: 't1',
      secondsPerDog: 70,
      element: 'Buried',
      level: 'Novice',
      judgeName: 'Dr. Smith',
    },
  ],
};

describe('JudgeEntryCounts', () => {
  it('renders report title', () => {
    render(<JudgeEntryCounts {...baseProps} />);
    expect(screen.getByText('Judge Entry Counts')).toBeInTheDocument();
  });

  it('renders judge name sections', () => {
    render(<JudgeEntryCounts {...baseProps} />);
    expect(screen.getByText('Dr. Smith')).toBeInTheDocument();
    expect(screen.getByText('Alice Brown')).toBeInTheDocument();
  });

  it('shows entry count per class', () => {
    render(<JudgeEntryCounts {...baseProps} />);
    // c1 has 2 entries, c2 has 1, c3 has 0
    const cells = screen.getAllByRole('cell');
    const countValues = cells.map(c => c.textContent);
    expect(countValues).toContain('2');
    expect(countValues).toContain('1');
    expect(countValues).toContain('0');
  });

  it('shows judge total entry count', () => {
    render(<JudgeEntryCounts {...baseProps} />);
    // Dr. Smith: c1(2) + c3(0) = 2 entries
    expect(screen.getByText(/Dr\. Smith.*2 entries/)).toBeInTheDocument();
  });

  it('does not show time column when sortOrder=standard', () => {
    render(<JudgeEntryCounts {...baseProps} />);
    expect(screen.queryByText('Est. Time')).not.toBeInTheDocument();
  });

  it('shows estimated time column when sortOrder=with-time', () => {
    render(<JudgeEntryCounts {...baseProps} sortOrder="with-time" />);
    const headers = screen.getAllByText('Est. Time');
    expect(headers.length).toBeGreaterThan(0);
    // 2 × 100s, 1 × 130s, then each judge's total and the grand total.
    expect(screen.getByText('3:20')).toBeInTheDocument();
    expect(screen.getByText('2:10')).toBeInTheDocument();
    expect(screen.getByText(/Dr\. Smith: 2 entries — estimated 3:20/)).toBeInTheDocument();
    expect(screen.getByText(/Alice Brown: 1 entries — estimated 2:10/)).toBeInTheDocument();
    expect(screen.getByText(/Grand Total: 3 entries — estimated 5:30/)).toBeInTheDocument();
  });

  it('shows estimated time column when includeEstimatedTime=true', () => {
    render(<JudgeEntryCounts {...baseProps} includeEstimatedTime={true} />);
    expect(screen.getAllByText('Est. Time').length).toBeGreaterThan(0);
  });

  it('groups classes with no judge under "Judge to be announced", never TBD (MYK9-1854)', () => {
    render(
      <JudgeEntryCounts
        {...baseProps}
        allClasses={[
          { id: 'c1', trialId: 't1', element: 'Container', level: 'Novice', judgeName: 'TBD' },
          { id: 'c2', trialId: 't1', element: 'Buried', level: 'Novice', judgeName: '' },
        ]}
      />
    );
    expect(screen.getAllByText('Judge to be announced')).toHaveLength(1);
    expect(screen.queryByText('TBD')).not.toBeInTheDocument();
  });

  it('names the trial and day over each judge’s classes (MYK9-3527)', () => {
    render(
      <JudgeEntryCounts
        {...baseProps}
        allTrials={[
          { id: 't1', date: '2026-03-14', name: 'Trial A', trialNumber: '1' },
          { id: 't2', date: '2026-03-15', name: 'Trial B', trialNumber: '2' },
        ]}
        allClasses={[
          { id: 'c2', trialId: 't2', element: 'Buried', level: 'Novice', judgeName: 'Dr. Smith' },
          {
            id: 'c1',
            trialId: 't1',
            element: 'Container',
            level: 'Novice',
            judgeName: 'Dr. Smith',
          },
        ]}
      />
    );
    const tables = screen.getAllByRole('table');
    expect(tables).toHaveLength(2);
    expect(tables[0]).toHaveTextContent(/Trial A.*3\/14\/2026.*Container/);
    expect(tables[0]).not.toHaveTextContent('Buried');
    expect(tables[1]).toHaveTextContent(/Trial B.*3\/15\/2026.*Buried/);
    expect(screen.getByText(/Dr\. Smith: 3 entries/)).toBeInTheDocument();
  });
});
