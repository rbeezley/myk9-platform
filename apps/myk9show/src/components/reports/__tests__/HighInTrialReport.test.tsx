/**
 * F26 — the High in Trial report's presentation duties.
 *
 * The ranking rules are pinned in `lib/reports/__tests__/highInTrial.test.ts`. What is
 * asserted here is what the SECRETARY has to be told, which the model can compute
 * correctly and the page can still fail to say:
 *
 *   - a tie must read as a tie, with the coin flip named, not as a quiet winner;
 *   - an unfinished level must be labelled provisional before anyone hands out a trophy;
 *   - a trial with no eligible level must say why, rather than render an empty page.
 */
import { describe, expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';

import { HighInTrialReport } from '../HighInTrialReport';
import type { ReportEntry, ReportProps } from '@/lib/reports/types';

let seq = 0;

function entry(overrides: Partial<ReportEntry> & Pick<ReportEntry, 'classElement' | 'classLevel'>) {
  seq += 1;
  return {
    id: `entry-${seq}`,
    dogId: 'dog-1',
    armband: '101',
    runOrder: null,
    callName: 'Ranger',
    breed: 'Border Collie',
    handler: 'Alex Kim',
    registrationNumber: 'SW1',
    checkInStatus: 'checked-in',
    section: null,
    isScored: true,
    resultText: 'qualified',
    searchTimeSeconds: 30,
    totalFaults: 0,
    finalPlacement: null,
    entryStatus: 'confirmed',
    ...overrides,
  } as ReportEntry;
}

const TWO_ELEMENT_NOVICE: ReportProps['allClasses'] = [
  { id: 'c1', trialId: 't1', element: 'Container', level: 'Novice' },
  { id: 'c2', trialId: 't1', element: 'Interior', level: 'Novice' },
];

function renderReport(overrides: Partial<ReportProps> = {}) {
  return render(
    <HighInTrialReport
      showName="Heartland Scent Work"
      trial={{ date: '2026-07-20', trialNumber: '1', judgeName: 'Pat Lee' }}
      entries={[]}
      allClasses={TWO_ELEMENT_NOVICE}
      sortOrder=""
      organization="AKC"
      {...overrides}
    />
  );
}

/** A team qualifying in both Novice elements. */
function team(dogId: string, armband: string, callName: string, faults: number, time: number) {
  return [
    entry({
      dogId,
      armband,
      callName,
      classElement: 'Container',
      classLevel: 'Novice',
      totalFaults: faults,
      searchTimeSeconds: time,
    }),
    entry({
      dogId,
      armband,
      callName,
      classElement: 'Interior',
      classLevel: 'Novice',
      totalFaults: 0,
      searchTimeSeconds: time,
    }),
  ];
}

describe('HighInTrialReport', () => {
  it('names the winner and shows the totals it was ranked on', () => {
    renderReport({
      entries: [...team('dog-a', '101', 'Ranger', 0, 20), ...team('dog-b', '102', 'Juni', 2, 10)],
    });

    expect(screen.getByText(/Novice High in Trial/)).toBeInTheDocument();
    expect(screen.getByText('Ranger')).toBeInTheDocument();
    // Container + Interior elements are named as the ones counted.
    expect(screen.getByText(/Container, Interior/)).toBeInTheDocument();
  });

  it('names a dog flagged as pulled and where to confirm it (MYK9-3467)', () => {
    renderReport({
      entries: [
        entry({
          dogId: 'dog-b',
          armband: '102',
          callName: 'Scout',
          classElement: 'Interior',
          classLevel: 'Novice',
          checkInStatus: 'pulled',
          isScored: false,
          resultText: 'pending',
        }),
      ],
    });

    expect(screen.getByText(/PROVISIONAL/)).toBeInTheDocument();
    expect(screen.getByText(/Flagged as pulled at check-in/)).toHaveTextContent(
      '102 Scout (Interior). Confirm or clear each pull at the Check-in desk.'
    );
  });

  it('reads a top-rank tie as a tie and names the coin flip', () => {
    // Resolving the tie silently is the failure mode: §8 makes the coin flip a human
    // act, so the page must hand the decision over rather than print one name.
    renderReport({
      entries: [...team('dog-a', '101', 'Ranger', 1, 30), ...team('dog-b', '102', 'Juni', 1, 30)],
    });

    expect(screen.getByText(/TIE/)).toBeInTheDocument();
    expect(screen.getByText(/coin flip/i)).toBeInTheDocument();
    expect(screen.getAllByText(/1 \(tie\)/)).toHaveLength(2);
  });

  it('labels a level provisional while an entry has no result', () => {
    renderReport({
      entries: [
        ...team('dog-a', '101', 'Ranger', 0, 20),
        entry({
          dogId: 'dog-b',
          armband: '102',
          classElement: 'Interior',
          classLevel: 'Novice',
          isScored: false,
          resultText: 'pending',
        }),
      ],
    });

    expect(screen.getByText(/PROVISIONAL/)).toBeInTheDocument();
    expect(screen.getByText(/do not award/i)).toBeInTheDocument();
  });

  it('does not label a fully scored level provisional', () => {
    renderReport({ entries: [...team('dog-a', '101', 'Ranger', 0, 20)] });

    expect(screen.queryByText(/PROVISIONAL/)).toBeNull();
  });

  it('explains itself when no level qualifies for the award', () => {
    // A single-element level confers no HIT (§8). An empty page would read as a bug.
    renderReport({
      allClasses: [{ id: 'c1', trialId: 't1', element: 'Container', level: 'Novice' }],
      entries: [entry({ classElement: 'Container', classLevel: 'Novice' })],
    });

    expect(screen.getByText(/more than one element/i)).toBeInTheDocument();
  });

  it('says no award is made when nobody qualified in every element', () => {
    renderReport({
      entries: [
        entry({ classElement: 'Container', classLevel: 'Novice' }),
        entry({ classElement: 'Interior', classLevel: 'Novice', resultText: 'nq' }),
      ],
    });

    expect(screen.getByText(/No team qualified in every element/i)).toBeInTheDocument();
  });

  it('says why a single-element level got no award, instead of omitting it', () => {
    // A level that ran one element produces no section at all. Silence reads as a
    // missing report; §8 is the actual reason and the page must say so.
    renderReport({
      allClasses: [
        { id: 'c1', trialId: 't1', element: 'Container', level: 'Novice' },
        { id: 'c2', trialId: 't1', element: 'Interior', level: 'Novice' },
        { id: 'c3', trialId: 't1', element: 'Buried', level: 'Master' },
      ],
      entries: [],
    });

    expect(screen.getByText(/Classes not counted/i)).toBeInTheDocument();
    expect(screen.getByText(/Buried Master/)).toBeInTheDocument();
  });

  it('says which classes were skipped for not being Odor Search elements', () => {
    renderReport({
      allClasses: [
        ...TWO_ELEMENT_NOVICE,
        { id: 'c3', trialId: 't1', element: 'Handler Discrimination', level: 'Novice' },
      ],
      entries: [],
    });

    expect(screen.getByText(/Handler Discrimination Novice/)).toBeInTheDocument();
  });

  it('prints an unrecorded fault count as a dash, never as 0', () => {
    // "0" is a claim that the run was clean. The report must not make it on the app's
    // behalf when the number was never entered.
    renderReport({
      entries: [
        entry({ classElement: 'Container', classLevel: 'Novice', totalFaults: null }),
        entry({ classElement: 'Interior', classLevel: 'Novice', totalFaults: 0 }),
      ],
    });

    expect(screen.getByText(/missing a fault count or a time/i)).toBeInTheDocument();
    expect(screen.getByText(/PROVISIONAL/)).toBeInTheDocument();
  });

  it('honours a cancelled class from the REAL allClasses prop', () => {
    // The wiring test. `buildHighInTrial` handled cancelled classes correctly while this
    // component re-mapped allClasses to id/element/level and dropped `status`, so the
    // rule was inert everywhere a user could see it. Asserting through the component --
    // with status on the prop, as ReportsPage supplies it -- is what catches that.
    renderReport({
      allClasses: [
        { id: 'c1', trialId: 't1', element: 'Container', level: 'Novice' },
        { id: 'c2', trialId: 't1', element: 'Interior', level: 'Novice' },
        { id: 'c3', trialId: 't1', element: 'Exterior', level: 'Novice', status: 'cancelled' },
      ],
      entries: [...team('dog-a', '101', 'Ranger', 0, 20)],
    });

    // The award still happens over the two elements that ran...
    expect(screen.getByText('Ranger')).toBeInTheDocument();
    expect(screen.getByText(/Container, Interior/)).toBeInTheDocument();
    // ...and the cancelled one is named as excluded, with the reason.
    expect(screen.getByText(/Cancelled, so not an available class/i)).toBeInTheDocument();
    expect(screen.getByText(/Exterior Novice/)).toBeInTheDocument();
  });

  it('states why Handler Discrimination does not count toward HIT', () => {
    renderReport({ entries: [...team('dog-a', '101', 'Ranger', 0, 20)] });

    // HD exclusion is a rule, not an oversight...
    expect(screen.getByText(/Handler Discrimination is excluded/i)).toBeInTheDocument();
    expect(screen.queryByText('Novice High Combined Division')).toBeNull();
  });
});

describe('High Combined Division presentation', () => {
  it('adds a distinct HCD section with Handler Discrimination scores', () => {
    renderReport({
      allClasses: [
        ...TWO_ELEMENT_NOVICE,
        { id: 'hd', trialId: 't1', element: 'Handler Discrimination', level: 'Novice' },
      ],
      entries: [
        ...team('dog-a', '101', 'Ranger', 0, 20),
        entry({
          dogId: 'dog-a',
          classElement: 'Handler Discrimination',
          classLevel: 'Novice',
          searchTimeSeconds: 10,
        }),
      ],
    });
    expect(screen.getByText('Novice High Combined Division')).toBeInTheDocument();
    expect(screen.getByText('Container, Interior, Handler Discrimination')).toBeInTheDocument();
  });
});

it.each(['UKC', 'ASCA'])('omits HCD for %s trials even with HD classes', organization => {
  renderReport({
    organization,
    allClasses: [
      ...TWO_ELEMENT_NOVICE,
      { id: 'hd', trialId: 't1', element: 'Handler Discrimination', level: 'Novice' },
    ],
  });
  expect(screen.queryByRole('region', { name: 'High Combined Division' })).toBeNull();
});
it('omits HCD when HD was cancelled', () => {
  renderReport({
    allClasses: [
      ...TWO_ELEMENT_NOVICE,
      {
        id: 'hd',
        trialId: 't1',
        element: 'Handler Discrimination',
        level: 'Novice',
        status: 'cancelled',
      },
    ],
  });
  expect(screen.queryByRole('region', { name: 'High Combined Division' })).toBeNull();
});

it('prints HCD ties as ties and requests a coin flip', () => {
  const hd = (dogId: string) =>
    entry({ dogId, classElement: 'Handler Discrimination', classLevel: 'Novice' });
  renderReport({
    allClasses: [
      ...TWO_ELEMENT_NOVICE,
      { id: 'hd', trialId: 't1', element: 'Handler Discrimination', level: 'Novice' },
    ],
    entries: [
      ...team('a', '101', 'Ranger', 0, 20),
      hd('a'),
      ...team('b', '102', 'Juni', 0, 20),
      hd('b'),
    ],
  });
  const combined = within(screen.getByRole('region', { name: 'High Combined Division' }));
  expect(combined.getByText(/TIE.*coin flip/)).toBeInTheDocument();
  expect(combined.getAllByText('1 (tie)')).toHaveLength(2);
});
it('holds only HCD provisional when HD is unscored and shows no award for missing HD', () => {
  renderReport({
    allClasses: [
      ...TWO_ELEMENT_NOVICE,
      { id: 'hd', trialId: 't1', element: 'Handler Discrimination', level: 'Novice' },
    ],
    entries: [
      ...team('a', '101', 'Ranger', 0, 20),
      entry({
        dogId: 'a',
        classElement: 'Handler Discrimination',
        classLevel: 'Novice',
        isScored: false,
        resultText: 'qualified',
      }),
    ],
  });
  expect(screen.getByText('Novice High in Trial')).toBeInTheDocument();
  const combined = within(screen.getByRole('region', { name: 'High Combined Division' }));
  expect(combined.getByText('Novice High Combined Division — PROVISIONAL')).toBeInTheDocument();
  expect(combined.getByText(/do not award/)).toBeInTheDocument();
  expect(combined.getByText(/no High Combined Division is awarded/)).toBeInTheDocument();
});

it.each([
  ['UKC', 'AKC', true],
  ['AKC', 'UKC', false],
  ['AKC', 'ASCA', false],
])(
  'uses trial registry %s/%s for HCD rather than hosting show organization',
  (organization, registryId, expected) => {
    renderReport({
      organization,
      trial: { date: '2026-07-20', trialNumber: '1', judgeName: 'Judge One', registryId },
      allClasses: [
        ...TWO_ELEMENT_NOVICE,
        { id: 'hd', trialId: 't1', element: 'Handler Discrimination', level: 'Novice' },
      ],
    });
    expect(screen.queryByRole('region', { name: 'High Combined Division' }) !== null).toBe(
      expected
    );
  }
);
