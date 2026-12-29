import { screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { render } from '@/test/utils/testUtils';
import { SecretaryCockpit } from '../SecretaryCockpit';
import type { SecretaryCockpitClassEntry } from '../cockpitClassEntries';
import { queueFor } from './queueFixture';
import type { SecretaryCockpitSnapshot } from '../secretaryCockpitTypes';

vi.mock('@/hooks/useMediaQuery', () => ({ useMediaQuery: () => true }));
vi.mock('@/hooks/useElementWidth', () => ({
  useElementWidth: () => ({ ref: { current: null }, width: 1200 }),
}));

const entries: SecretaryCockpitClassEntry[] = [
  {
    nodeId: 'entry:a',
    queue: queueFor('entry:a', '101', 'scored'),
    entryId: 'a',
    checkInValue: 'completed',
    deskEditable: false,
    lockedReason: 'Scored, so the status is locked',
    armband: '101',
    dogName: 'Piper',
    breed: 'Border Collie',
    handler: 'Dana Lee',
    checkIn: { value: 'completed', label: 'Complete', kind: 'complete' },
    state: 'scored',
    counted: true,
    notCheckedIn: false,
    place: null,
    result: 'Q',
  },
  {
    nodeId: 'entry:b',
    queue: queueFor('entry:b', '102', 'in-ring'),
    entryId: 'b',
    checkInValue: 'in-ring',
    deskEditable: false,
    lockedReason: 'In the ring, so ringside controls the status',
    armband: '102',
    dogName: 'Willow',
    handler: 'Sam Ortiz',
    checkIn: { value: 'in-ring', label: 'In ring', kind: 'active' },
    state: 'in-ring',
    counted: true,
    notCheckedIn: false,
    place: null,
    result: null,
  },
  {
    nodeId: 'entry:c',
    queue: queueFor('entry:c', '103', 'waiting'),
    entryId: 'c',
    checkInValue: 'no-status',
    deskEditable: true,
    lockedReason: null,
    armband: '103',
    dogName: 'Moss',
    handler: 'Kim Wu',
    checkIn: { value: 'no-status', label: 'Not checked in', kind: 'neutral' },
    state: 'waiting',
    counted: true,
    notCheckedIn: true,
    place: 1,
    result: null,
  },
  {
    nodeId: 'entry:d',
    queue: queueFor('entry:d', '104', 'pulled'),
    entryId: 'd',
    checkInValue: 'pulled',
    deskEditable: false,
    lockedReason: null,
    armband: '104',
    dogName: 'Juno',
    handler: 'Pat Roe',
    checkIn: { value: 'pulled', label: 'Pulled', kind: 'muted' },
    state: 'pulled',
    counted: false,
    notCheckedIn: false,
    place: null,
    result: null,
  },
];

const snapshot: SecretaryCockpitSnapshot = {
  showId: 'show-1',
  timeZone: 'America/Chicago',
  registryId: 'AKC',
  now: new Date('2026-07-20T14:00:00.000Z'),
  printTrackingInUse: false,
  checklistInUse: false,
  trials: [{ id: 'trial-1', date: '2026-07-20', number: '1', order: 0 }],
  classes: [
    {
      id: 'class-1',
      trialId: 'trial-1',
      name: 'Container Novice',
      classOrder: 0,
      lifecycle: 'in-progress',
      entryCount: 4,
      scoredCount: 1,
      actions: [],
      attention: [],
      paperwork: [],
      entryRows: [],
      entries,
    },
  ],
};

const heldRows = (count: number) =>
  Array.from({ length: count }, (_, index) => ({
    entryId: `held-${index}`,
    armband: String(200 + index),
    dogName: `Held ${index}`,
    state: 'waiting' as const,
    holdsClassOpen: true,
    markedAbsent: false,
    awaitingApproval: false,
  }));

describe('the focused class entries table (MYK9-1782)', () => {
  it('lists every entry in run order with its run status, result and check-in', () => {
    render(<SecretaryCockpit snapshot={snapshot} canManageShow onCommand={vi.fn()} />, {
      initialRoute: '/shows/show-1',
    });
    const rows = screen.getAllByTestId('class-entry-row');
    expect(rows).toHaveLength(4);
    // The handler rides under the dog, with the breed (MYK9-2968).
    expect(within(rows[0]!).getByText(/^Border Collie · /)).toBeInTheDocument();
    expect(within(rows[0]!).getByText('Scored')).toBeInTheDocument();
    expect(within(rows[0]!).getByText('Q')).toBeInTheDocument();
    expect(within(rows[1]!).getByText('Willow')).toBeInTheDocument();
    expect(within(rows[1]!).getAllByText('In ring')).toHaveLength(2);
    // A dog that has not turned up says so once in Run status, in grey with a hollow mark
    // (MYK9-2968: plain words, no pills).
    const notCheckedIn = within(rows[2]!).getAllByText('Not checked in');
    expect(notCheckedIn).toHaveLength(1);
    expect(notCheckedIn[0]).toHaveAttribute('data-outlined', 'true');
    expect(notCheckedIn[0]!.className).toContain('text-muted-foreground');
    expect(within(rows[2]!).queryByText('Waiting')).not.toBeInTheDocument();
    expect(within(rows[0]!).getByText('Scored')).not.toHaveAttribute('data-outlined');
    expect(within(rows[3]!).getAllByText('Pulled')).toHaveLength(2);
    // Place in line (blank once a dog is scored, in the ring or pulled), then the per-dog menu.
    expect(rows.map(row => within(row).getAllByRole('cell')[0]!.textContent)).toEqual([
      '',
      '',
      '1',
      '',
    ]);
    expect(
      within(within(rows[0]!).getAllByRole('cell').at(-1)!).getByRole('button', {
        name: /^Actions for/,
      })
    ).toBeInTheDocument();
  });

  it('names the dog in the ring and does not repeat the class counts as tiles (MYK9-2141)', () => {
    render(<SecretaryCockpit snapshot={snapshot} canManageShow onCommand={vi.fn()} />, {
      initialRoute: '/shows/show-1',
    });
    const work = screen.getByTestId('focused-class-work');
    // Pinned on a laptop, the dog in the ring ends the one-line next step (MYK9-2968).
    expect(within(work).getByTestId('in-ring-inline')).toHaveTextContent('Armband 102, Willow');
    // The schedule card carries the counts.
    const terms = [...work.querySelectorAll('dt')].map(term => term.textContent);
    expect(terms).not.toContain('Entered');
    expect(terms).not.toContain('Scored');
    expect(terms).not.toContain('Still to run');
  });

  const withClass = (
    overrides: Partial<SecretaryCockpitSnapshot['classes'][number]>
  ): SecretaryCockpitSnapshot => ({
    ...snapshot,
    classes: [{ ...snapshot.classes[0]!, ...overrides }],
  });

  it("shows a scored dog's time, faults and placement in its Result cell", () => {
    const scored = {
      ...entries[0]!,
      runFacts: { ran: true, faults: 1, timeStr: '1:01.23', elementTimeStr: '', placement: 2 },
    };
    render(
      <SecretaryCockpit
        snapshot={withClass({ entries: [scored, ...entries.slice(1)] })}
        canManageShow
        onCommand={vi.fn()}
      />,
      { initialRoute: '/shows/show-1' }
    );
    const cell = within(screen.getAllByTestId('class-entry-row')[0]!).getByTestId(
      'class-entry-result'
    );
    expect(cell).toHaveTextContent('Q');
    expect(cell).toHaveTextContent('1 fault');
    expect(cell).toHaveTextContent('1:01.23');
    expect(cell).toHaveTextContent('2nd');
  });

  it('does not count or call a class empty while its entries are unread', () => {
    render(
      <SecretaryCockpit snapshot={withClass({ entries: [] })} canManageShow onCommand={vi.fn()} />,
      { initialRoute: '/shows/show-1' }
    );
    expect(screen.queryByTestId('in-ring-tile')).not.toBeInTheDocument();
    expect(screen.getByTestId('class-entries-empty')).toHaveTextContent(
      'The entries for this class have not loaded yet.'
    );
  });

  it('says a class whose entries are all held is waiting for registration numbers, not unloaded', () => {
    render(
      <SecretaryCockpit
        snapshot={withClass({
          entries: [],
          entryCount: 6,
          entriesHeld: 6,
          heldEntries: heldRows(6),
        })}
        canManageShow
        onCommand={vi.fn()}
      />,
      { initialRoute: '/shows/show-1' }
    );
    const empty = screen.getByTestId('class-entries-empty');
    expect(empty).toHaveTextContent('All 6 entries are waiting for a registration number.');
    expect(empty).not.toHaveTextContent('have not loaded');
    expect(screen.getByRole('link', { name: 'Add the numbers' })).toHaveAttribute(
      'href',
      '/shows/show-1/entries?tab=exceptions&exception=registration-needed'
    );
    // Read, not unloaded: the class's next step still shows above the entries.
    expect(screen.getByTestId('class-checklist-summary')).toBeInTheDocument();
  });

  it('explains a class whose only entries were moved out or not accepted', () => {
    render(
      <SecretaryCockpit
        snapshot={withClass({ entries: [], entryCount: 0, entriesFiltered: 2 })}
        canManageShow
        onCommand={vi.fn()}
      />,
      { initialRoute: '/shows/show-1' }
    );
    expect(screen.getByTestId('class-entries-empty')).toHaveTextContent(
      'No entries on the run list. 2 entries were moved out or not accepted.'
    );
  });

  it('says one held entry in the singular', () => {
    render(
      <SecretaryCockpit
        snapshot={withClass({
          entries: [],
          entryCount: 1,
          entriesHeld: 1,
          heldEntries: heldRows(1),
        })}
        canManageShow
        onCommand={vi.fn()}
      />,
      { initialRoute: '/shows/show-1' }
    );
    expect(screen.getByTestId('class-entries-empty')).toHaveTextContent(
      'The 1 entry is waiting for a registration number.'
    );
  });

  it('still shows the table when some entries run and some are held', () => {
    render(
      <SecretaryCockpit
        snapshot={withClass({ entries, entryCount: 6, entriesHeld: 2, heldEntries: heldRows(2) })}
        canManageShow
        onCommand={vi.fn()}
      />,
      { initialRoute: '/shows/show-1' }
    );
    expect(screen.queryByTestId('class-entries-empty')).not.toBeInTheDocument();
    expect(screen.getAllByTestId('class-entry-row').length).toBeGreaterThan(0);
  });

  it('says a class with no entries has none, and still names the ones left out', () => {
    render(
      <SecretaryCockpit
        snapshot={withClass({ entries: [], entryCount: 0, scoredCount: 0, entriesHidden: 2 })}
        canManageShow
        onCommand={vi.fn()}
      />,
      { initialRoute: '/shows/show-1' }
    );
    expect(screen.getByTestId('class-entries-empty')).toHaveTextContent(
      'No entries in this class yet.'
    );
    expect(screen.getByTestId('class-entries-hidden')).toHaveTextContent(
      '2 more entries are not shown here.'
    );
  });

  it('shows the dog in the ring, the count and the status on the schedule card', () => {
    render(<SecretaryCockpit snapshot={snapshot} canManageShow onCommand={vi.fn()} />, {
      initialRoute: '/shows/show-1',
    });
    const status = screen.getByTestId('class-status-line');
    expect(status).toHaveTextContent('Armband 102 Willow in the ring');
    expect(status).toHaveTextContent('In progress');
    expect(status).toHaveTextContent('1 of 3 scored');
    expect(within(status).getByRole('progressbar', { hidden: true })).toHaveAttribute(
      'aria-valuenow',
      '1'
    );
  });
});
