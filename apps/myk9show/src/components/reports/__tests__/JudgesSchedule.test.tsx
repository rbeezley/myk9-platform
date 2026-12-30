import { render, screen } from '@testing-library/react';
import { JudgesSchedule } from '../JudgesSchedule';
import type { ReportProps } from '@/lib/reports/types';

const baseProps: ReportProps = {
  showName: 'Spring Scent Trial 2026',
  organization: 'AKC',
  sortOrder: 'trial-date',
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
      trialId: 't1',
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
      trialId: 't1',
      classId: 'c1',
    },
  ],
  allTrials: [{ id: 't1', date: '2026-04-12', name: 'Trial 1', trialNumber: 'Trial 1' }],
  allClasses: [
    {
      id: 'c1',
      trialId: 't1',
      secondsPerDog: 100,
      element: 'Buried',
      level: 'Novice',
      judgeName: 'Dr. Jane Smith',
    },
    {
      id: 'c2',
      trialId: 't1',
      secondsPerDog: 130,
      element: 'Container',
      level: 'Novice',
      judgeName: 'Alice Brown',
    },
  ],
};

describe('JudgesSchedule', () => {
  it('renders report title', () => {
    render(<JudgesSchedule {...baseProps} />);
    expect(screen.getByText(/Judging Schedule/i)).toBeInTheDocument();
  });

  it('renders trial section with date', () => {
    render(<JudgesSchedule {...baseProps} />);
    expect(screen.getByText(/Trial 1/i)).toBeInTheDocument();
    expect(screen.getByText(/4\/12\/2026/)).toBeInTheDocument();
  });

  it('shows class with entry count', () => {
    render(<JudgesSchedule {...baseProps} />);
    expect(screen.getByText(/Buried Novice/i)).toBeInTheDocument();
    // 2 entries in c1
    const cells = screen.getAllByRole('cell');
    expect(cells.some(c => c.textContent === '2')).toBe(true);
  });

  it('multiplies the entries by the class’s own time per dog', () => {
    render(<JudgesSchedule {...baseProps} />);
    expect(screen.getByText('3:20')).toBeInTheDocument(); // 2 × 100s
  });

  it('drops the Est. Time column when no class has a time per dog (MYK9-3769)', () => {
    const classes = baseProps.allClasses!.map(cls => ({ ...cls, secondsPerDog: undefined }));
    render(<JudgesSchedule {...baseProps} allClasses={classes} />);
    expect(screen.queryByText('Est. Time')).not.toBeInTheDocument();
    expect(screen.queryByText('3:20')).not.toBeInTheDocument();
  });

  it('shows judge name per class', () => {
    render(<JudgesSchedule {...baseProps} entries={[]} />);
    expect(screen.getByText('Dr. Jane Smith')).toBeInTheDocument();
    expect(screen.getByText('Alice Brown')).toBeInTheDocument();
  });

  it('prints "Judge to be announced" for a class with no judge, never TBD (MYK9-1854)', () => {
    render(
      <JudgesSchedule
        {...baseProps}
        entries={[]}
        allClasses={[
          { id: 'c3', trialId: 't1', element: 'Exterior', level: 'Novice', judgeName: 'TBD' },
          { id: 'c4', trialId: 't1', element: 'Vehicle', level: 'Novice', judgeName: '' },
        ]}
      />
    );
    expect(screen.getAllByText('Judge to be announced')).toHaveLength(2);
    expect(screen.queryByText('TBD')).not.toBeInTheDocument();
  });

  it('sorts classes by judge name when sortOrder=judge-name', () => {
    render(<JudgesSchedule {...baseProps} entries={[]} sortOrder="judge-name" />);
    const rows = screen.getAllByRole('row');
    // Alice Brown (A) should appear before Dr. Jane Smith (D)
    expect(rows[1]).toHaveTextContent('Alice Brown');
    expect(rows[2]).toHaveTextContent('Dr. Jane Smith');
  });

  it('sorts classes with no judge (blank, legacy TBD) after named judges (MYK9-1853)', () => {
    render(
      <JudgesSchedule
        {...baseProps}
        entries={[]}
        sortOrder="judge-name"
        allClasses={[
          { id: 'c3', trialId: 't1', element: 'Exterior', level: 'Novice', judgeName: 'TBD' },
          { id: 'c4', trialId: 't1', element: 'Vehicle', level: 'Novice', judgeName: '' },
          ...(baseProps.allClasses ?? []),
        ]}
      />
    );
    const rows = screen.getAllByRole('row');
    expect(rows[1]).toHaveTextContent('Alice Brown');
    expect(rows[2]).toHaveTextContent('Dr. Jane Smith');
    expect(rows[3]).toHaveTextContent('Exterior');
    expect(rows[4]).toHaveTextContent('Vehicle');
  });

  it('tells apart the A and B sections and a Preliminary class (MYK9-3768)', () => {
    const base = { trialId: 't1', element: 'Interior', judgeName: 'Alice Brown' };
    render(
      <JudgesSchedule
        {...baseProps}
        entries={[]}
        allClasses={[
          { ...base, id: 'a', level: 'Novice', section: 'A' },
          { ...base, id: 'b', level: 'Novice', section: 'B' },
          { ...base, id: 'c', level: 'Advanced' },
          { ...base, id: 'd', level: 'Advanced', nameExtra: 'Preliminary' },
        ]}
      />
    );
    const names = screen
      .getAllByRole('row')
      .slice(1)
      .map(row => row.querySelector('td')?.textContent);
    expect(names).toEqual([
      'Interior Novice A',
      'Interior Novice B',
      'Interior Advanced',
      'Interior Advanced Preliminary',
    ]);
  });

  it("lists classes in the rulebook's order, not the order they were read (MYK9-3798)", () => {
    const base = { trialId: 't1', judgeName: 'Alice Brown' };
    render(
      <JudgesSchedule
        {...baseProps}
        entries={[]}
        allClasses={[
          { ...base, id: 'a', element: 'Exterior', level: 'Novice' },
          { ...base, id: 'b', element: 'Container', level: 'Master' },
          { ...base, id: 'c', element: 'Container', level: 'Novice' },
        ]}
      />
    );
    const names = screen
      .getAllByRole('row')
      .slice(1)
      .map(row => row.querySelector('td')?.textContent);
    expect(names).toEqual(['Container Novice', 'Container Master', 'Exterior Novice']);
  });

  it('leaves off a class with no dog once the show has entries (MYK9-3798)', () => {
    render(<JudgesSchedule {...baseProps} />);
    expect(screen.getByText('Buried Novice')).toBeInTheDocument();
    expect(screen.queryByText('Container Novice')).not.toBeInTheDocument();
  });

  it('lists every class before the show has any entry (MYK9-3798)', () => {
    render(<JudgesSchedule {...baseProps} entries={[]} />);
    expect(screen.getByText('Buried Novice')).toBeInTheDocument();
    expect(screen.getByText('Container Novice')).toBeInTheDocument();
  });

  it("titles a UKC show with UKC's own sport name", () => {
    render(<JudgesSchedule {...baseProps} organization="UKC" />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'UKC Nosework Show Judging Schedule'
    );
  });
});
