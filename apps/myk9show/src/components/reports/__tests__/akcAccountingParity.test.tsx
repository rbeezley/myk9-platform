/**
 * MYK9-2718 / MYK9-2719: the Secretary's Certification, the Results Sheet and the
 * Result Catalog count withdrawn, pulled, absent and qualifying dogs the way the
 * AKC XML does. The XML is produced by the real formatter from the same dogs.
 */
import { render, screen, within } from '@/test/utils/testUtils';
import { describe, expect, it } from 'vitest';
import {
  AKCScentWorkFormatter,
  countUnscoredAKCEntries,
  type AKCSubmissionEntry,
} from '@myk9/secretary';
import { resolveCatalogResult } from '@/lib/reports/catalogFields';
import { ResultCatalog } from '../ResultCatalog';
import { ResultsSheet } from '../ResultsSheet';
import { TrialSecretaryCertification } from '../TrialSecretaryCertification';
import type { ReportEntry, ReportProps } from '@/lib/reports/types';

function dog(overrides: Partial<ReportEntry>): ReportEntry {
  return {
    id: 'e',
    armband: '101',
    runOrder: null,
    callName: 'Dog',
    breed: 'Labrador Retriever',
    handler: 'Jane Mitchell',
    registrationNumber: null,
    checkInStatus: 'completed',
    section: null,
    isScored: true,
    resultText: 'pending',
    searchTimeSeconds: null,
    totalFaults: null,
    finalPlacement: null,
    entryStatus: 'completed',
    trialId: 't1',
    classId: 'c1',
    ...overrides,
  };
}

// One class: a qualifier, a non-qualifier, a withdrawn dog, a pulled dog (the
// secretary's pull is `scratched`), an absent dog, and the superseded half of a move.
const classDogs: ReportEntry[] = [
  dog({
    id: 'q',
    armband: '101',
    callName: 'Qualifier',
    resultText: 'qualified',
    finalPlacement: 1,
  }),
  dog({ id: 'nq', armband: '102', callName: 'Nonq', resultText: 'nq' }),
  dog({
    id: 'wd',
    armband: '103',
    callName: 'Wanda',
    entryStatus: 'withdrawn',
    checkInStatus: 'no-status',
  }),
  dog({
    id: 'pulled',
    armband: '104',
    callName: 'Polly',
    entryStatus: 'scratched',
    checkInStatus: 'no-status',
  }),
  dog({
    id: 'abs',
    armband: '105',
    callName: 'Abby',
    entryStatus: 'absent',
    checkInStatus: 'no-status',
  }),
  dog({
    id: 'moved',
    armband: '106',
    callName: 'Moved',
    entryStatus: 'moved',
    checkInStatus: 'no-status',
  }),
];

function toXmlEntry(entry: ReportEntry): AKCSubmissionEntry {
  return {
    dogName: entry.callName,
    breed: entry.breed,
    registrationNumber: 'HP12345601',
    handlerName: entry.handler,
    className: 'Novice A - Container',
    element: 'Container',
    level: 'Novice',
    section: 'A',
    resultCode: '',
    searchTimeSeconds: null,
    totalFaults: null,
    finalPlacement: entry.finalPlacement,
    armbandNumber: Number(entry.armband),
    trialId: 't1',
    classId: 'c1',
    dogRegisteredName: null,
    dogGender: null,
    ownerName: null,
    ownerAddress: null,
    timeLimitSeconds: null,
    entryStatus: entry.entryStatus ?? null,
    checkInStatus: entry.checkInStatus,
    resultStatus: entry.resultText as AKCSubmissionEntry['resultStatus'],
  };
}

/** numEntries / numStarters / numWithdrawals / numQualifying read off the XML itself. */
function xmlCounts(entries: ReportEntry[]) {
  const xml = AKCScentWorkFormatter.formatXml({
    show: {
      id: 's1',
      name: 'Show',
      clubName: 'Club',
      date: '2026-12-06',
      clubLicenseNumber: '1',
      secretaryName: 'Sec',
      secretaryEmail: 'sec@example.com',
    },
    trials: [
      {
        id: 't1',
        trialNumber: 1,
        date: '2026-12-06',
        judgeName: 'Judge',
        organization: 'AKC',
        sportType: 'scent_work',
        eventNumber: '2026193001',
      },
    ],
    entries: entries.map(toXmlEntry),
  });
  const read = (name: string) => Number(new RegExp(`${name}="(\\d+)"`).exec(xml)?.[1]);
  return {
    entries: read('numEntries'),
    starters: read('numStarters'),
    withdrawals: read('numWithdrawals'),
    qualifying: read('numQualifying'),
  };
}

const baseProps: ReportProps = {
  showName: 'Show',
  organization: 'AKC',
  sortOrder: 'armband',
  entries: classDogs,
  allTrials: [{ id: 't1', date: '2026-12-06', trialNumber: '1', registryId: 'AKC' }],
  allClasses: [{ id: 'c1', trialId: 't1', element: 'Container', level: 'Novice' }],
};

function classFacts(container: HTMLElement): Record<string, string> {
  const facts: Record<string, string> = {};
  container.querySelectorAll('.catalog-class-fact').forEach(fact => {
    facts[fact.querySelector('dt')?.textContent?.replace(/:\s*$/, '') ?? ''] =
      fact.querySelector('dd')?.textContent ?? '';
  });
  return facts;
}

function statRow(label: RegExp) {
  return screen.getByText(label).closest('tr')!;
}

describe('report counts match the AKC XML', () => {
  const xml = xmlCounts(classDogs);

  it('the XML counts the fixture as expected (guards the fixture itself)', () => {
    // Withdrawn + pulled are withdrawals; the absent dog is out of starters; moved is not listed.
    expect(xml).toEqual({ entries: 3, starters: 2, withdrawals: 2, qualifying: 1 });
  });

  it('the Result Catalog header equals the XML', () => {
    const { container } = render(<ResultCatalog {...baseProps} />);
    const facts = classFacts(container);
    expect(Number(facts.Entries)).toBe(xml.entries);
    expect(Number(facts.Competing)).toBe(xml.starters);
    expect(Number(facts.Withdrawn)).toBe(xml.withdrawals);
    expect(Number(facts.Qualifying)).toBe(xml.qualifying);
  });

  it('the Result Catalog lists the withdrawn, pulled and absent dogs and marks them', () => {
    render(<ResultCatalog {...baseProps} />);
    const rowFor = (armband: string) =>
      screen
        .getAllByRole('cell')
        .find(cell => cell.textContent === armband)!
        .closest('tr')!;
    expect(within(rowFor('103')).getByText('WD')).toBeInTheDocument();
    expect(within(rowFor('104')).getByText('WD')).toBeInTheDocument();
    expect(within(rowFor('105')).getByText('ABS')).toBeInTheDocument();
    expect(screen.queryByText('Call: Moved')).not.toBeInTheDocument();
  });

  it('the non-AKC Result Catalog counts and marks the same way', () => {
    const { container } = render(
      <ResultCatalog
        {...baseProps}
        organization="UKC"
        allTrials={[{ id: 't1', date: '2026-12-06', trialNumber: '1', registryId: 'UKC' }]}
      />
    );
    expect(container.querySelector('.catalog-class-summary')).toHaveTextContent(
      `Entries: ${xml.entries} · Starters: ${xml.starters} · Withdrawn: ${xml.withdrawals} · Qualified: ${xml.qualifying}`
    );
    expect(screen.getAllByText('Withdrawn')).toHaveLength(2);
    expect(screen.getByText('Absent')).toBeInTheDocument();
    expect(screen.queryByText('Moved')).not.toBeInTheDocument();
  });

  it('the Results Sheet footer equals the XML and no withdrawn or pulled dog reads pending', () => {
    const { container } = render(<ResultsSheet {...baseProps} />);
    const footer = container.querySelector('.footer-left')!;
    expect(footer).toHaveTextContent(`Class Entries: ${xml.entries}`);
    expect(footer).toHaveTextContent(`Starters: ${xml.starters}`);
    expect(footer).toHaveTextContent(`Withdrawn: ${xml.withdrawals}`);
    expect(footer).toHaveTextContent(`Qualified Entries: ${xml.qualifying}`);
    expect(screen.queryByText(/pending/i)).not.toBeInTheDocument();
    expect(screen.getAllByText('Withdrawn')).toHaveLength(2);
    expect(screen.getByText('Absent')).toBeInTheDocument();
    expect(screen.queryByText('Moved')).not.toBeInTheDocument();
  });

  it('the Secretary Certification prints the XML entries, starters, withdrawals and qualifying', () => {
    render(<TrialSecretaryCertification {...baseProps} />);
    expect(within(statRow(/Total Entries/i)).getByText(String(xml.entries))).toBeInTheDocument();
    expect(within(statRow(/Total Runs/i)).getByText(String(xml.starters))).toBeInTheDocument();
    expect(
      within(statRow(/Total Withdrawals/i)).getByText(String(xml.withdrawals))
    ).toBeInTheDocument();
    expect(
      within(statRow(/Total Qualifying/i)).getByText(String(xml.qualifying))
    ).toBeInTheDocument();
  });
});

describe('a held entry (awaiting a registration number)', () => {
  const held = dog({
    id: 'held',
    armband: '107',
    callName: 'Holly',
    awaitingRegistrationNumber: true,
    resultText: 'nq',
  });
  const withHeld = [...classDogs, held];

  it('stays off the run-list reports but is in the certification, like the submission', () => {
    const xml = xmlCounts(withHeld);
    expect(xml.entries).toBe(4);
    const { container } = render(<ResultCatalog {...baseProps} entries={withHeld} />);
    expect(screen.queryByText('Call: Holly')).not.toBeInTheDocument();
    expect(Number(classFacts(container).Entries)).toBe(3);
    render(<TrialSecretaryCertification {...baseProps} entries={withHeld} />);
    expect(within(statRow(/Total Entries/i)).getByText(String(xml.entries))).toBeInTheDocument();
    expect(within(statRow(/Total Runs/i)).getByText(String(xml.starters))).toBeInTheDocument();
  });
});

describe('a legacy DQ placement on a pending row', () => {
  it('is unscored for the submission and prints no result on paper', () => {
    const legacy = dog({ id: 'legacy', resultText: 'pending', finalPlacement: 10000 });
    expect(countUnscoredAKCEntries([toXmlEntry(legacy)])).toBe(1);
    expect(resolveCatalogResult(legacy)).toBe('');
  });
});
