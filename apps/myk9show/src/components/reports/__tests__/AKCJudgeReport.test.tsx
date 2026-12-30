import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@/test/utils/testUtils';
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
  // Page 2 repeats the judge and date, so these look at page 1 alone.
  const firstPage = () => {
    const { container } = render(<AKCJudgeReport {...baseProps} />);
    return within(container.querySelector<HTMLElement>('.report-page')!);
  };

  it('renders report title', () => {
    expect(firstPage().getByText(/Judge.s Report/i)).toBeInTheDocument();
  });

  it('renders judge name in header', () => {
    expect(firstPage().getByText(/Dr. Jane Smith/i)).toBeInTheDocument();
  });

  it('renders trial date in header', () => {
    expect(firstPage().getByText(/4\/12\/2026/)).toBeInTheDocument();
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

describe("AKC Judge's Report follows AKC's form (MYK9-3799)", () => {
  const text = () => {
    const { container } = render(<AKCJudgeReport {...baseProps} />);
    return container.textContent?.replace(/\s+/g, ' ') ?? '';
  };

  it("asks AKC's questions in AKC's wording", () => {
    const page = text();
    for (const wording of [
      'Only one form need be submitted for each set of trials hosted by the same club.',
      'Location:',
      'Were there any reportable problems at the show site?',
      'Was the site adequate for the classes being offered?',
      'Did you or the club provide a non-entered, qualified Demo Dog(s) for all of your classes? If the required Demo Dog(s) was not utilized as planned, please explain why an entered dog was used.',
      'Did the club provide you with adequate information about the site 60 days prior to trial to help you plan your searches? (Floorplan or layout, pictures, etc.)',
      'Did you, or did the club provide the following materials:',
      'Odors:',
      'Vessels:',
      'Distractions:',
      'Containers:',
      'Did the club provide adequate volunteers?',
      'Were there dedicated spectator areas?',
      'Was the event committee present daily?',
      'Any other comments:',
      'ScentWork@akc.org',
      '8051 Arco Corporate Dr, Ste. 100',
    ]) {
      expect(page).toContain(wording);
    }
  });

  it("asks nothing AKC's form does not", () => {
    const page = text();
    for (const wording of [/90 days/, /aggression/i, /misconduct/i, /judging there again/i]) {
      expect(page).not.toMatch(wording);
    }
  });

  it('puts Yes and No on the six questions AKC gives them to', () => {
    const { container } = render(<AKCJudgeReport {...baseProps} />);
    const answered = [...container.querySelectorAll('.form-question')]
      .filter(question => /☐ Yes\s+☐ No/.test(question.textContent ?? ''))
      .map(question => question.querySelector('strong')?.textContent?.slice(0, 30));
    expect(answered).toEqual([
      'Were there any reportable prob',
      'Was the site adequate for the ',
      'Did the club provide you with ',
      'Did the club provide adequate ',
      'Were there dedicated spectator',
      'Was the event committee presen',
    ]);
  });

  it('offers Me, Club and N/A for each of the four materials', () => {
    const { container } = render(<AKCJudgeReport {...baseProps} />);
    const rows = [...container.querySelectorAll('[data-testid="material"]')].map(row =>
      row.textContent?.replace(/\s+/g, ' ')
    );
    expect(rows).toEqual(
      ['Odors', 'Vessels', 'Distractions', 'Containers'].map(m => `${m}:☐ Me☐ Club☐ N/A`)
    );
  });

  it('prints two pages for each judge, as the form does', () => {
    const { container } = render(<AKCJudgeReport {...baseProps} />);
    expect(container.querySelectorAll('.report-page.akc-judge')).toHaveLength(2);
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
