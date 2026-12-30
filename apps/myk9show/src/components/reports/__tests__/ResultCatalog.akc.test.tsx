/**
 * MYK9-1009: the Result Catalog on an AKC show is the AKC marked catalog
 * (Scent Work Regulations Ch.3 §36-37). These tests render realistic class data
 * and assert what a reader of the printed page would see.
 */
import { render, screen, within } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { ResultCatalog } from '../ResultCatalog';
import type { ReportEntry, ReportProps } from '@/lib/reports/types';

function dog(overrides: Partial<ReportEntry>): ReportEntry {
  return {
    id: 'e',
    armband: '101',
    runOrder: 1,
    callName: 'Dog',
    breed: 'Labrador Retriever',
    handler: 'Jane Mitchell',
    registrationNumber: null,
    checkInStatus: null,
    section: null,
    isScored: true,
    resultText: 'pending',
    searchTimeSeconds: null,
    totalFaults: null,
    finalPlacement: null,
    entryStatus: 'confirmed',
    trialId: 't1',
    classId: 'c1',
    ...overrides,
  };
}

const entries: ReportEntry[] = [
  // Placed first; handler is the owner, so no handler line prints.
  dog({
    id: 'q1',
    armband: '101',
    callName: 'Buddy',
    breed: 'Golden Retriever',
    registrationNumber: 'SS12345601',
    registeredName: 'Sunny Meadow Buddy Holly',
    dateOfBirth: '2020-03-05',
    ownerName: 'Jane Mitchell',
    ownerAddress: '12 Oak Lane, Austin, TX 78701',
    resultText: 'qualified',
    searchTimeSeconds: 47.5,
    totalFaults: 0,
    finalPlacement: 1,
  }),
  // Placed second; handler is someone other than the owner.
  dog({
    id: 'q2',
    armband: '102',
    callName: 'Pepper',
    handler: 'Carlos Rivera',
    ownerName: 'Dana Cole',
    ownerAddress: '9 Elm Court, Round Rock, TX 78664',
    handlerDiffersFromOwner: true,
    resultText: 'qualified',
    searchTimeSeconds: 61.25,
    totalFaults: 1,
    finalPlacement: 2,
  }),
  dog({
    id: 'nq1',
    armband: '103',
    callName: 'Scout',
    ownerName: 'Ravi Patel',
    resultText: 'nq',
    searchTimeSeconds: 180,
    totalFaults: 2,
    finalPlacement: 9996,
  }),
  dog({
    id: 'exc1',
    armband: '104',
    callName: 'Maple',
    ownerName: 'Lee Park',
    resultText: 'excused',
    searchTimeSeconds: 33,
    totalFaults: 0,
    resultReason: 'Handler corrected the dog in the search area',
  }),
  dog({ id: 'abs1', armband: '105', callName: 'Gus', ownerName: 'Tia Wong', resultText: 'absent' }),
  dog({
    id: 'wd1',
    armband: '106',
    callName: 'Daisy',
    ownerName: 'Pam Ortiz',
    entryStatus: 'withdrawn',
    withdrawalReasonCode: 'in_season',
    isScored: false,
  }),
  dog({
    id: 'wd2',
    armband: '107',
    callName: 'Rex',
    ownerName: 'Al Burns',
    entryStatus: 'withdrawn',
    withdrawalReasonCode: 'judge_change',
    isScored: false,
  }),
  // A pull is reported to AKC as a withdrawal (WHLD), so the catalog marks it so.
  dog({
    id: 'pull1',
    armband: '108',
    callName: 'Fig',
    ownerName: 'Moe Díaz',
    entryStatus: 'scratched',
    isScored: false,
  }),
  // The source row of a move-up was never a dog in this class.
  dog({
    id: 'moved1',
    armband: '109',
    callName: 'Hopper',
    entryStatus: 'moved',
    isScored: false,
  }),
];

const akcProps: ReportProps = {
  showName: 'Spring Scent Trial',
  organization: 'AKC',
  sortOrder: 'armband',
  entries,
  allTrials: [{ id: 't1', date: '2026-04-12', trialNumber: '1', registryId: 'AKC' }],
  allClasses: [
    {
      id: 'c1',
      trialId: 't1',
      element: 'Buried',
      level: 'Novice',
      judgeName: 'Ruth Hale',
      timeLimitSeconds: 180,
    },
  ],
};

const facts = (page: Element): Record<string, string> =>
  Object.fromEntries(
    [...page.querySelectorAll('.akc-fact, .akc-total')].map(fact => [
      fact.querySelector('dt')?.textContent?.replace(/:$/, '') ?? '',
      fact.querySelector('dd')?.textContent ?? '',
    ])
  );

const classPages = (): string[] =>
  [...document.querySelectorAll('.akc-page')].map(page => {
    const f = facts(page);
    return [f['Trial #'], f['Trial Date'], f.Element, f.Level, f.Section].join(' | ');
  });

/** The dog's block, found by its armband. */
function blockFor(armband: string): HTMLElement {
  return screen
    .getAllByTestId('akc-dog')
    .find(block => block.querySelector('.akc-armband')?.textContent === armband)!;
}

const part = (armband: string, selector: string): string =>
  blockFor(armband).querySelector(selector)?.textContent ?? '';

describe('ResultCatalog on an AKC show (AKC results catalog)', () => {
  it('heads the page as the AKC-provided catalog does', () => {
    const { container } = render(
      <ResultCatalog
        {...akcProps}
        clubName="Lakes Kennel Club"
        allTrials={[{ ...akcProps.allTrials![0]!, eventNumber: '2026193001' }]}
      />
    );
    expect(screen.getAllByRole('heading', { level: 1 })[0]).toHaveTextContent(
      'AKC Scent Work Results'
    );
    expect(container.querySelector('.akc-club')).toHaveTextContent('Lakes Kennel Club2026193001');
    expect(facts(container)).toEqual({
      'Trial Date': '4/12/2026',
      'Trial #': '1',
      Judge: 'Ruth Hale',
      Element: 'Buried',
      Level: 'Novice',
      Section: '-',
      'Max Time 1': '03:00',
      // 9 rows, less the moved-up source row = 8 listed; 3 withdrawn;
      // entered = 8 - 3; started = entered less the one absence.
      Entered: '5',
      Started: '4',
      Qualified: '2',
      Withdrawn: '3',
    });
  });

  it('prints each area maximum time a class has', () => {
    const { container } = render(
      <ResultCatalog
        {...akcProps}
        allClasses={[
          { ...akcProps.allClasses![0]!, timeLimitArea2Seconds: 90, timeLimitArea3Seconds: null },
        ]}
      />
    );
    expect(facts(container)).toMatchObject({ 'Max Time 1': '03:00', 'Max Time 2': '01:30' });
    expect(facts(container)).not.toHaveProperty('Max Time 3');
  });

  it('lists every dog in the class except the moved-up source row', () => {
    render(<ResultCatalog {...akcProps} />);
    expect(screen.queryByText('Hopper')).not.toBeInTheDocument();
    expect(screen.getByText('Fig')).toBeInTheDocument();
    expect(screen.getAllByTestId('akc-dog')).toHaveLength(8);
  });

  it('prints the placed dog with every field of the AKC layout', () => {
    render(
      <ResultCatalog
        {...akcProps}
        entries={[{ ...entries[0]!, sex: 'female' }, ...entries.slice(1)]}
      />
    );
    const block = within(blockFor('101'));
    for (const text of [
      'SS12345601',
      'Sunny Meadow Buddy Holly',
      'Buddy',
      '3/5/2020',
      'Female',
      'Golden Retriever',
      '12 Oak Lane, Austin, TX 78701',
      'JH #:',
      '00:47.50',
      'Qualified',
    ]) {
      expect(block.getByText(text)).toBeInTheDocument();
    }
    expect(part('101', '.akc-place')).toBe('1');
  });

  it('always prints the handler, beside the owner', () => {
    render(<ResultCatalog {...akcProps} />);
    const people = (armband: string) =>
      [...blockFor(armband).querySelectorAll('.akc-person')].map(node => node.textContent);
    expect(people('101')).toEqual(['Jane Mitchell', 'Jane Mitchell']);
    expect(people('102')).toEqual(['Dana Cole', 'Carlos Rivera']);
    expect(part('102', '.akc-place')).toBe('2');
  });

  it('prints the junior handler number beside JH #', () => {
    render(
      <ResultCatalog
        {...akcProps}
        entries={[dog({ armband: '121', juniorHandlerNumber: 'J-15' })]}
      />
    );
    expect(blockFor('121')).toHaveTextContent('JH #: J-15');
  });

  it('keeps the Jr. mark on a junior handler', () => {
    render(
      <ResultCatalog
        {...akcProps}
        entries={[
          dog({
            id: 'jr',
            armband: '120',
            handler: 'Sam Lee',
            ownerName: 'Sam Lee',
            handlerIsJunior: true,
          }),
        ]}
      />
    );
    expect(within(blockFor('120')).getByText('Sam Lee Jr.')).toBeInTheDocument();
  });

  it.each([
    ['103', 'NQ', 'NQ', '03:00.00', '2'],
    ['104', 'EXC', 'Excused: Handler corrected the dog in the search area', '00:33.00', '0'],
    ['105', 'ABS', 'Absent', '', ''],
    ['106', 'AIS', 'Withdrawn (AIS)', '', ''],
    ['107', 'AJC', 'Withdrawn (AJC)', '', ''],
    ['108', 'WD', 'Withdrawn (WD)', '', ''],
  ])('prints armband %s with result %s', (armband, code, status, time, faults) => {
    render(<ResultCatalog {...akcProps} />);
    expect(part(armband, '.akc-place')).toBe(code);
    expect(part(armband, '.akc-status')).toBe(status);
    expect(part(armband, '.akc-time')).toBe(`Time: ${time}`);
    expect(blockFor(armband).querySelector('.akc-grid')!.lastElementChild!.textContent).toBe(
      faults
    );
  });

  it('prints the result code, not a leftover placement, for a dog that did not qualify', () => {
    const scratched = dog({ id: 'old', armband: '111', resultText: 'nq', finalPlacement: 1 });
    render(<ResultCatalog {...akcProps} entries={[scratched]} />);
    expect(part('111', '.akc-place')).toBe('NQ');
  });

  it('prints DQ with its reason for a disqualified dog', () => {
    const disqualified = dog({
      id: 'dq1',
      armband: '110',
      resultText: 'disqualified',
      searchTimeSeconds: 12,
      resultReason: 'Attacked a person in the search area',
    });
    render(<ResultCatalog {...akcProps} entries={[disqualified]} />);
    expect(part('110', '.akc-place')).toBe('DQ');
    expect(part('110', '.akc-status')).toBe('Disqualified: Attacked a person in the search area');
  });

  it('prints a blank where a dog or owner field was not read, never a guess', () => {
    render(
      <ResultCatalog
        {...akcProps}
        entries={[dog({ id: 'bare', armband: '110', callName: 'Nova', resultText: 'nq' })]}
      />
    );
    const cells = [...blockFor('110').querySelector('.akc-grid')!.children].map(
      cell => cell.textContent
    );
    // registration, registered name, DOB, sex, owner and address are all blank.
    for (const index of [1, 2, 5, 6, 9, 11]) expect(cells[index]).toBe('');
    expect(cells[3]).toBe('Nova');
  });

  it('starts each class on its own pages with an initials line and page numbers', () => {
    const many = Array.from({ length: 14 }, (_, index) =>
      dog({ id: `m${index}`, armband: String(200 + index), resultText: 'nq' })
    );
    const { container } = render(
      <ResultCatalog
        {...akcProps}
        entries={[...many, dog({ id: 'other', armband: '300', classId: 'c2' })]}
        allClasses={[
          ...akcProps.allClasses!,
          { id: 'c2', trialId: 't1', element: 'Container', level: 'Novice', judgeName: 'Ann Ide' },
        ]}
      />
    );
    const pages = [...container.querySelectorAll('.akc-page')];
    // Container sorts first (1 dog); Buried's 14 dogs take three pages.
    expect(pages.map(page => page.querySelectorAll('.akc-dog').length)).toEqual([1, 6, 6, 2]);
    expect(pages.map(page => page.querySelector('.akc-page-number')!.textContent)).toEqual([
      'Page 1 of 4',
      'Page 2 of 4',
      'Page 3 of 4',
      'Page 4 of 4',
    ]);
    for (const page of pages) {
      expect(page.querySelector('.akc-foot')).toHaveTextContent('Initials');
      expect(page.querySelector('.akc-foot .akc-initials')).not.toBeNull();
      expect(facts(page)).toHaveProperty('Element');
    }
    expect(screen.queryByText(/Judge.?s Signature/i)).not.toBeInTheDocument();
  });

  // MYK9-3784: the AKC submission lists only classes with a dog, and so does this print.
  it('prints no page for a class with no dog to list', () => {
    render(
      <ResultCatalog
        {...akcProps}
        allClasses={[
          { id: 'empty', trialId: 't1', element: 'Container', level: 'Novice' },
          ...akcProps.allClasses!,
          { id: 'moved-only', trialId: 't1', element: 'Interior', level: 'Novice' },
        ]}
        entries={[...entries, dog({ id: 'm', classId: 'moved-only', entryStatus: 'moved' })]}
      />
    );
    const pages = [...document.querySelectorAll('.akc-page')];
    expect(new Set(pages.map(page => facts(page).Element))).toEqual(new Set(['Buried']));
    expect(pages.at(-1)!.querySelector('.akc-page-number')).toHaveTextContent(
      `Page ${pages.length} of ${pages.length}`
    );
  });

  it('says there are no results when no class has a dog to list', () => {
    render(<ResultCatalog {...akcProps} entries={[dog({ entryStatus: 'moved' })]} />);
    expect(screen.getByText('No results found.')).toBeInTheDocument();
    expect(document.querySelector('.akc-page')).toBeNull();
  });

  it('keeps the legacy layout for a non-AKC trial in the same show data', () => {
    render(
      <ResultCatalog
        {...akcProps}
        organization="UKC"
        allTrials={[{ id: 't1', date: '2026-04-12', trialNumber: '1', registryId: 'UKC' }]}
      />
    );
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'UKC Nosework Show Results'
    );
    expect(screen.queryByText('DOB:')).not.toBeInTheDocument();
    // UKC/ASCA sign-off is out of MYK9-1009's scope: the per-class signature stays.
    expect(document.querySelector('.akc-initials')).toBeNull();
    expect(screen.getAllByText("Judge's Signature:")).toHaveLength(1);
  });

  it('names the trial and date on each class page on a multi-trial show', () => {
    render(
      <ResultCatalog
        {...akcProps}
        entries={[
          dog({ id: 'a', armband: '101', classId: 'c1', trialId: 't1' }),
          dog({ id: 'b', armband: '201', classId: 'c2', trialId: 't2' }),
        ]}
        allTrials={[
          { id: 't1', date: '2026-11-07', trialNumber: '1', registryId: 'AKC' },
          {
            id: 't2',
            name: 'Sunday Trial',
            date: '2026-11-08',
            trialNumber: '2',
            registryId: 'AKC',
          },
        ]}
        allClasses={[
          { id: 'c1', trialId: 't1', element: 'Container', level: 'Novice', section: 'A' },
          { id: 'c2', trialId: 't2', element: 'Container', level: 'Novice', section: '-' },
        ]}
      />
    );
    expect(classPages()).toEqual([
      '1 | 11/7/2026 | Container | Novice | A',
      'Sunday Trial | 11/8/2026 | Container | Novice | -',
    ]);
  });

  it('flags an owner who was read but has no address, and stays quiet for an unread one', () => {
    render(
      <ResultCatalog
        {...akcProps}
        entries={[
          dog({ id: 'read', armband: '301', ownerName: 'Read Blank', ownerAddressMissing: true }),
          dog({ id: 'unread', armband: '302', ownerName: 'Not Read' }),
          dog({
            id: 'has',
            armband: '303',
            ownerName: 'Has Addr',
            ownerAddress: '1 A St, Austin, TX 78701',
          }),
        ]}
      />
    );
    expect(within(blockFor('301')).getByText('No address on file')).toBeInTheDocument();
    expect(within(blockFor('302')).queryByText('No address on file')).not.toBeInTheDocument();
    expect(within(blockFor('303')).queryByText('No address on file')).not.toBeInTheDocument();
  });

  it('prints the top notice only when the owner and date-of-birth read did not complete', () => {
    const notice = /could not be loaded. Reprint when online before sending to AKC/;
    const { rerender } = render(
      <ResultCatalog {...akcProps} catalogProfilesReadComplete={false} />
    );
    expect(screen.getByRole('alert')).toHaveTextContent(notice);
    expect(screen.queryByText('No address on file')).not.toBeInTheDocument();
    rerender(<ResultCatalog {...akcProps} catalogProfilesReadComplete />);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    rerender(<ResultCatalog {...akcProps} />);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('lists classes in §37 order whatever order they were run in', () => {
    render(
      <ResultCatalog
        {...akcProps}
        entries={[
          dog({ id: 'a', armband: '101', classId: 'c1' }),
          dog({ id: 'b', armband: '102', classId: 'c2' }),
          dog({ id: 'c', armband: '103', classId: 'c3' }),
        ]}
        allClasses={[
          { id: 'c3', trialId: 't1', element: 'Buried', level: 'Novice', section: 'A' },
          { id: 'c2', trialId: 't1', element: 'Container', level: 'Master' },
          { id: 'c1', trialId: 't1', element: 'Container', level: 'Novice', section: 'A' },
        ]}
      />
    );
    expect(classPages()).toEqual([
      '1 | 4/12/2026 | Container | Novice | A',
      '1 | 4/12/2026 | Container | Master | -',
      '1 | 4/12/2026 | Buried | Novice | A',
    ]);
  });

  it('lists a bare withdrawal (no reason code) as withdrawn, as the AKC XML does', () => {
    render(
      <ResultCatalog
        {...akcProps}
        entries={[
          dog({ id: 'ok', armband: '101', callName: 'Kept', resultText: 'qualified' }),
          dog({ id: 'wd', armband: '102', callName: 'Declined', entryStatus: 'withdrawn' }),
        ]}
      />
    );
    expect(screen.getByText('Kept')).toBeInTheDocument();
    expect(part('102', '.akc-place')).toBe('WD');
  });
});
