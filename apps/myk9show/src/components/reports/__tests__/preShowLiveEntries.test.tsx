import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { render, screen } from '@/test/utils/testUtils';
import { ShowCatalog } from '../ShowCatalog';
import { JudgesSchedule } from '../JudgesSchedule';
import { ShowEntryCounts } from '../ShowEntryCounts';
import { TrialEntryCounts } from '../TrialEntryCounts';
import { BreedEntryCounts } from '../BreedEntryCounts';
import { JudgeEntryCounts } from '../JudgeEntryCounts';
import { TrialSecretaryReport } from '../TrialSecretaryReport';
import { AKCScentWorkTransferFormPreview } from '../AKCScentWorkTransferFormPreview';
import { AKCScentWorkEntryForm } from '../AKCScentWorkEntryForm';
import { dogsWithLiveEntries } from '@/lib/reports/entryFormUtils';
import type { EntryFormDog } from '@/lib/reports/entryFormTypes';
import type { ReportEntry, ReportProps } from '@/lib/reports/types';

// MYK9-2721: Ranger moved up (the old Container row is `moved`), Rosie withdrew, Ollie was pulled.
// Six rows, three live dogs: Ranger (Interior), Buddy (Container) and Max (Interior).
function row(id: string, callName: string, classId: string, extra: Partial<ReportEntry>) {
  const interior = classId === 'c2';
  return {
    id,
    dogId: `dog-${callName}`,
    armband: id,
    runOrder: null,
    callName,
    breed: callName === 'Max' ? 'Beagle' : 'Lab',
    handler: `${callName} handler`,
    registrationNumber: null,
    checkInStatus: null,
    section: 'A',
    isScored: false,
    resultText: null,
    searchTimeSeconds: null,
    totalFaults: null,
    finalPlacement: null,
    trialId: 't1',
    classId,
    classElement: interior ? 'Interior' : 'Container',
    classLevel: 'Novice',
    classSection: 'A',
    ...extra,
  } satisfies ReportEntry;
}

const entries: ReportEntry[] = [
  row('101', 'Ranger', 'c1', { entryStatus: 'moved' }),
  row('102', 'Ranger', 'c2', { entryStatus: 'confirmed' }),
  row('103', 'Rosie', 'c1', { entryStatus: 'withdrawn' }),
  row('104', 'Ollie', 'c2', { checkInStatus: 'pulled' }),
  row('105', 'Buddy', 'c1', { entryStatus: 'confirmed' }),
  row('106', 'Max', 'c2', { entryStatus: 'confirmed' }),
];

const props: ReportProps = {
  showName: 'Mock Show',
  organization: 'AKC',
  sortOrder: 'armband',
  trial: { date: '2026-04-12', trialNumber: '1', judgeName: 'Dr. Jane Smith' },
  entries,
  allTrials: [{ id: 't1', date: '2026-04-12', name: 'Trial 1', trialNumber: '1' }],
  allClasses: [
    { id: 'c1', trialId: 't1', element: 'Container', level: 'Novice', judgeName: 'Alice Brown' },
    { id: 'c2', trialId: 't1', element: 'Interior', level: 'Novice', judgeName: 'Alice Brown' },
  ],
};

function bodyText(): string {
  return (document.body.textContent ?? '').replace(/\s+/g, ' ');
}

describe('pre-show reports leave out withdrawn, pulled and moved entries (MYK9-2721)', () => {
  it('Show Catalog lists Ranger once and counts three entries', () => {
    render(<ShowCatalog {...props} />);
    expect(bodyText()).toContain('Total Entries: 3');
    expect(screen.getAllByText('Ranger')).toHaveLength(1);
    expect(screen.queryByText('Rosie')).not.toBeInTheDocument();
    expect(screen.queryByText('Ollie')).not.toBeInTheDocument();
  });

  it('Judge’s Schedule counts only live entries per class', () => {
    render(<JudgesSchedule {...props} />);
    const rows = screen.getAllByRole('row');
    const container = rows.find(r => r.textContent?.includes('Container Novice'));
    const interior = rows.find(r => r.textContent?.includes('Interior Novice'));
    // Container: Buddy only (Ranger moved, Rosie withdrawn). Interior: Ranger and Max (Ollie pulled).
    expect(container?.textContent).toContain('Alice Brown1');
    expect(interior?.textContent).toContain('Alice Brown2');
  });

  it('Show, Trial, Breed and Judge Entry Counts total three', () => {
    const { unmount: u1 } = render(<ShowEntryCounts {...props} />);
    expect(bodyText()).toContain('Show Entry Total: 3');
    u1();

    const { unmount: u2 } = render(<TrialEntryCounts {...props} />);
    expect(bodyText()).toContain('Trial Entry Total: 3');
    u2();

    const { unmount: u3 } = render(<BreedEntryCounts {...props} />);
    expect(bodyText()).toContain('Total Entries: 3');
    u3();

    render(<JudgeEntryCounts {...props} />);
    expect(bodyText()).toContain('Grand Total: 3 entries');
  });

  it('Trial Secretary Report counts the moved entry once and keeps withdrawals at closing', () => {
    render(<TrialSecretaryReport {...props} />);
    // 6 rows minus the superseded half of Ranger's move; Rosie and Ollie still count at closing.
    expect(screen.getByText('Total # of Entries at closing:').nextSibling).toHaveTextContent('5');
  });

  it('Transfer Form renders no page for a withdrawn or moved entry or an empty class', () => {
    const forDog = (name: string) => (
      <AKCScentWorkTransferFormPreview
        {...props}
        dogId={`dog-${name}`}
        entries={entries.filter(e => e.callName === name)}
      />
    );
    const markup = (node: React.ReactElement) => renderToStaticMarkup(node);

    expect(markup(forDog('Rosie'))).toBe('');
    expect(markup(<AKCScentWorkTransferFormPreview {...props} entries={[]} />)).toBe('');
    expect(markup(forDog('Buddy'))).toContain('Class From:');
  });

  it('an All classes print joins one live page and no page for the empty class', () => {
    const live = renderToStaticMarkup(
      <AKCScentWorkTransferFormPreview
        {...props}
        entries={entries.filter(e => e.classId === 'c1')}
      />
    );
    const empty = renderToStaticMarkup(<AKCScentWorkTransferFormPreview {...props} entries={[]} />);
    const document = [live, empty].join('');
    expect(document.match(/class="report-page"/g)).toHaveLength(1);
  });
});

function dog(dogId: string, statuses: Array<[string | null, string | null]>): EntryFormDog {
  return {
    dogId,
    callName: dogId,
    breed: 'Lab',
    sex: null,
    dateOfBirth: null,
    registration: null,
    breeder: null,
    sire: null,
    dam: null,
    owner: { firstName: 'A', lastName: 'B' },
    handler: null,
    handlerDateOfBirth: null,
    handlerJuniorHandlerNumbers: undefined,
    armband: null,
    entries: statuses.map(([entryStatus, checkInStatus], i) => ({
      id: `${dogId}-${i}`,
      trialId: 't1',
      classId: 'c1',
      element: 'Container',
      level: 'Novice A',
      armband: null,
      handler: null,
      handlerId: null,
      submittedAt: null,
      entryStatus,
      checkInStatus,
    })),
  } as unknown as EntryFormDog;
}

describe('AKC Entry Form pages (MYK9-2721)', () => {
  const dogs = [
    dog('Rosie', [['withdrawn', null]]),
    dog('Ollie', [['confirmed', 'pulled']]),
    dog('Ranger', [['moved', null]]),
    dog('Buddy', [['confirmed', null]]),
    dog('Mixed', [
      ['withdrawn', null],
      ['confirmed', null],
    ]),
  ];

  it('keeps only dogs with at least one live entry', () => {
    expect(dogsWithLiveEntries(dogs).map(d => d.dogId)).toEqual(['Buddy', 'Mixed']);
  });

  it('prints no page when every dog is withdrawn, pulled or moved', () => {
    render(
      <AKCScentWorkEntryForm
        {...props}
        showId="s1"
        entryFormData={{
          dogs: dogs.slice(0, 3),
          secretary: null,
          trials: [],
          show: null,
          isLoading: false,
          isError: false,
        }}
      />
    );
    expect(document.body.textContent).toBe('');
  });
});
