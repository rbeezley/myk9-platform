import { render, screen } from '@testing-library/react';
import { JudgesCertification } from '../JudgesCertification';
import type { ReportProps } from '@/lib/reports/types';

const baseProps: ReportProps = {
  showName: 'Spring Scent Trial 2026',
  clubName: 'Norwegian Elkhound Association of America',
  organization: 'AKC',
  sortOrder: '',
  trial: { date: '2026-04-12', trialNumber: '1', judgeName: 'Kathy R Echols' },
  allClasses: [
    { id: 'c1', trialId: 't1', element: 'Container', level: 'Novice', judgeName: 'Kathy R Echols' },
    { id: 'c2', trialId: 't1', element: 'Buried', level: 'Novice', judgeName: 'Kathy R Echols' },
  ],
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
      isScored: true,
      resultText: 'Q',
      searchTimeSeconds: null,
      totalFaults: 0,
      finalPlacement: 1,
      classId: 'c1',
      classElement: 'Container',
    },
    {
      id: 'e2',
      armband: '102',
      runOrder: 2,
      callName: 'Max',
      breed: 'GSD',
      handler: 'Bob',
      registrationNumber: null,
      checkInStatus: null,
      section: null,
      isScored: true,
      resultText: 'NQ',
      searchTimeSeconds: null,
      totalFaults: 1,
      finalPlacement: 9996,
      classId: 'c1',
      classElement: 'Container',
    },
    {
      id: 'e3',
      armband: '103',
      runOrder: 3,
      callName: 'Rex',
      breed: 'Beagle',
      handler: 'Alice',
      registrationNumber: null,
      checkInStatus: null,
      section: null,
      isScored: true,
      resultText: 'Q',
      searchTimeSeconds: null,
      totalFaults: 0,
      finalPlacement: 1,
      classId: 'c2',
      classElement: 'Buried',
    },
  ],
};

describe('JudgesCertification', () => {
  it('renders certification title', () => {
    render(<JudgesCertification {...baseProps} />);
    expect(screen.getByText(/Scent Work Judge.?s Certification/i)).toBeInTheDocument();
  });

  it('shows judge name', () => {
    render(<JudgesCertification {...baseProps} />);
    expect(screen.getByText('Kathy R Echols')).toBeInTheDocument();
  });

  it('shows qualifying count per element', () => {
    render(<JudgesCertification {...baseProps} />);
    const rows = screen.getAllByRole('row');
    expect(
      rows.some(r => r.textContent?.includes('Container') && r.textContent?.includes('1'))
    ).toBe(true);
    expect(rows.some(r => r.textContent?.includes('Buried') && r.textContent?.includes('1'))).toBe(
      true
    );
  });

  it('shows correct total qualifying count', () => {
    render(<JudgesCertification {...baseProps} />);
    // Total = 2 (1 Container Q + 1 Buried Q)
    expect(screen.getByText(/Total/i).closest('tr')).toHaveTextContent('2');
  });

  // MYK9-3533: the results file does not count a withdrawn dog's stored Q.
  it('does not count a Q stored on a withdrawn entry', () => {
    const withdrawn = { ...baseProps.entries[0]!, id: 'e4', entryStatus: 'withdrawn' };
    render(<JudgesCertification {...baseProps} entries={[...baseProps.entries, withdrawn]} />);
    expect(screen.getByText(/Total/i).closest('tr')).toHaveTextContent(/2$/);
  });

  it('renders signature line', () => {
    render(<JudgesCertification {...baseProps} />);
    expect(screen.getByText(/Judge.?s Signature/i)).toBeInTheDocument();
  });

  it('formats the trial date instead of printing the raw ISO value', () => {
    // Regression: line 35 rendered {trial.date} raw, so a date-only ISO string
    // ('2026-04-12') reached the DOM unformatted while every sibling report shows
    // '4/12/2026'. Must go through formatReportDate.
    render(<JudgesCertification {...baseProps} />);
    expect(screen.getByText(/4\/12\/2026/)).toBeInTheDocument();
    expect(screen.queryByText(/2026-04-12/)).not.toBeInTheDocument();
  });

  it('never prints "Unknown Judge" when there is no trial (MYK9-1854)', () => {
    render(<JudgesCertification {...baseProps} trial={undefined} />);
    expect(screen.queryByText(/Unknown Judge/)).not.toBeInTheDocument();
  });
});

describe('JudgesCertification with two judges in one trial (MYK9-2720)', () => {
  const makeEntry = (id: string, classId: string, classElement: string) => ({
    ...baseProps.entries[0]!,
    id,
    classId,
    classElement,
    resultText: 'Q',
  });
  const twoJudgeProps: ReportProps = {
    ...baseProps,
    trial: { date: '2026-12-06', trialNumber: '1', judgeName: 'Multiple judges' },
    allClasses: [
      {
        id: 'i-a',
        trialId: 't1',
        element: 'Interior',
        level: 'Novice',
        judgeName: 'Anthony Ginter',
      },
      { id: 'c-a', trialId: 't1', element: 'Container', level: 'Novice', judgeName: 'Pat Donovan' },
      { id: 'i-b', trialId: 't1', element: 'Interior', level: 'Novice', judgeName: 'Pat Donovan' },
    ],
    entries: [
      makeEntry('g1', 'i-a', 'Interior'),
      ...Array.from({ length: 7 }, (_, i) => makeEntry(`d${i}`, 'c-a', 'Container')),
      makeEntry('d-i', 'i-b', 'Interior'),
    ],
  };

  const pagesOf = (container: HTMLElement) =>
    Array.from(container.querySelectorAll<HTMLElement>('.report-page'));
  const countFor = (page: HTMLElement, label: string) =>
    Array.from(page.querySelectorAll('tr'))
      .find(row => row.querySelector('td')?.textContent?.startsWith(label))
      ?.querySelectorAll('td')[1]?.textContent;

  it('prints one page per judge, each with only that judge’s counts', () => {
    const { container } = render(<JudgesCertification {...twoJudgeProps} />);
    const pages = pagesOf(container);
    expect(pages).toHaveLength(2);

    const [ginter, donovan] = pages as [HTMLElement, HTMLElement];
    expect(ginter).toHaveTextContent('Anthony Ginter');
    expect(ginter).not.toHaveTextContent('Multiple judges');
    expect(countFor(ginter, 'Interior')).toBe('1');
    expect(countFor(ginter, 'Container')).toBeUndefined();
    expect(countFor(ginter, 'Total')).toBe('1');

    expect(donovan).toHaveTextContent('Pat Donovan');
    expect(countFor(donovan, 'Interior')).toBe('1');
    expect(countFor(donovan, 'Container')).toBe('7');
    expect(countFor(donovan, 'Total')).toBe('8');
  });

  it('still prints one page for a one-judge trial', () => {
    const { container } = render(<JudgesCertification {...baseProps} />);
    expect(pagesOf(container)).toHaveLength(1);
  });
});
