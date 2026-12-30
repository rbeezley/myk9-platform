import { describe, expect, it } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import { AKCJudgeReport } from '../AKCJudgeReport';
import type { ReportEntry, ReportProps } from '@/lib/reports/types';

const baseProps: ReportProps = {
  showName: 'Spring Scent Trial 2026',
  organization: 'AKC',
  clubName: 'Twin Cities Dog Club',
  sortOrder: '',
  entries: [],
  trial: { date: '2026-04-12', trialNumber: '1', judgeName: 'Dr. Jane Smith' },
  allClasses: [
    { id: 'c1', trialId: 't1', element: 'Container', level: 'Novice', judgeName: 'Dr. Jane Smith' },
  ],
};

describe('AKCJudgeReport', () => {
  it('renders report title', () => {
    render(<AKCJudgeReport {...baseProps} />);
    expect(screen.getByText(/Judge.s Report/i)).toBeInTheDocument();
  });

  it('renders judge name in header', () => {
    render(<AKCJudgeReport {...baseProps} />);
    expect(screen.getByText(/Dr. Jane Smith/i)).toBeInTheDocument();
  });

  it('renders trial date in header', () => {
    render(<AKCJudgeReport {...baseProps} />);
    expect(screen.getByText(/4\/12\/2026/)).toBeInTheDocument();
  });

  it('renders at least 3 yes/no question sections with checkboxes', () => {
    render(<AKCJudgeReport {...baseProps} />);
    const yesCheckboxes = screen.getAllByText(/☐ Yes/);
    expect(yesCheckboxes.length).toBeGreaterThanOrEqual(3);
  });

  it('renders show name when provided', () => {
    render(<AKCJudgeReport {...baseProps} />);
    expect(screen.getByText('Spring Scent Trial 2026')).toBeInTheDocument();
  });

  it('renders a signature line', () => {
    render(<AKCJudgeReport {...baseProps} />);
    expect(screen.getByText(/Judge.s Signature/i)).toBeInTheDocument();
  });
});

const cls = (id: string, element: string, level: string) => ({
  id,
  trialId: 't1',
  element,
  level,
  status: 'completed',
  judgeName: 'Pat Donovan',
});

const dog = (classId: string, over: Partial<ReportEntry> = {}) =>
  ({
    id: `dog-${classId}`,
    classId,
    entryStatus: 'accepted',
    resultText: 'q',
    ...over,
  }) as ReportEntry;

const props = (entries: ReportEntry[]): ReportProps => ({
  showName: 'Fall Trial',
  sortOrder: '',
  entries,
  trial: { date: '2026-12-06', trialNumber: '1', registryId: 'AKC', judgeName: 'Pat Donovan' },
  allClasses: [
    cls('detective', 'Detective', ''),
    cls('buried-master', 'Buried', 'Master'),
    cls('interior', 'Interior', 'Novice'),
    cls('container-adv', 'Container', 'Advanced'),
    cls('container-nov', 'Container', 'Novice'),
  ],
});

const judged = (entries: ReportEntry[]) =>
  render(<AKCJudgeReport {...props(entries)} />).container.querySelector(
    '[data-testid="classes-judged"]'
  )?.textContent;

describe("AKC Judge's Report classes judged (MYK9-3797)", () => {
  it('lists only classes a dog ran in, in element and level order', () => {
    expect(
      judged([
        dog('detective'),
        dog('interior'),
        dog('container-adv'),
        dog('container-nov'),
        dog('buried-master', { entryStatus: 'moved', resultText: undefined }),
      ])
    ).toBe('Classes Judged: Container Novice, Container Advanced, Interior Novice, Detective');
  });

  it('leaves out a class whose only dog never ran', () => {
    expect(judged([dog('interior'), dog('buried-master', { checkInStatus: 'pulled' })])).toBe(
      'Classes Judged: Interior Novice'
    );
  });

  it('counts a dog still waiting for its registration number', () => {
    expect(judged([dog('interior', { awaitingRegistrationNumber: true })])).toBe(
      'Classes Judged: Interior Novice'
    );
  });

  it('leaves out a class with no result recorded yet', () => {
    expect(judged([dog('interior'), dog('buried-master', { resultText: undefined })])).toBe(
      'Classes Judged: Interior Novice'
    );
  });

  it('prints no list when no dog ran', () => {
    expect(judged([])).toBeUndefined();
  });
});
