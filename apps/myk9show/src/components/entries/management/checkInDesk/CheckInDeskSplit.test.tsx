/** The split-pane desk (MYK9-3588): who is shown, where focus goes, Undo and the day switch. */
import { screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@/test/utils/testUtils';
import { EntryStatus, PaymentStatus } from '@/types/show-registration-types';
import type { CheckInStatus } from '@myk9/core';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import { resetReplica, writeReplicaRow } from './storedRowsReplica';
import { StoredRowsDesk } from './storedRowsTestUtils';

const h = vi.hoisted(() => ({
  updateReplicatedCheckInStatus: vi.fn(),
  readStoredCheckInFacts: vi.fn(),
  width: 1200,
}));

vi.mock('@/services/replication/ReplicatedEntriesTable', async () => ({
  replicatedEntriesTable: (await import('./storedRowsReplica')).replicaEntriesTable,
}));
vi.mock('@/services/replication/ReplicatedClassesTable', async () => ({
  replicatedClassesTable: (await import('./storedRowsReplica')).replicaClassesTable,
}));
vi.mock('@/services/show-day/checkInStatus', () => ({
  updateReplicatedCheckInStatus: h.updateReplicatedCheckInStatus,
  readStoredCheckInFacts: h.readStoredCheckInFacts,
}));
vi.mock('@/hooks/useElementWidth', () => ({
  useElementWidth: () => ({ ref: { current: null }, width: h.width }),
}));
vi.mock('@/pages/secretary/useShowDeskScheduleRead', () => ({
  useShowDeskScheduleRead: () => ({
    readPending: false,
    readFailed: false,
    retry: vi.fn(),
    trials: ['08', '09'].map(day => ({
      id: `trial-${day}`,
      showId: 'show-1',
      name: `Trial ${day}`,
      trialNumber: day,
      trialDate: `2026-07-${day}`,
      timezone: 'America/New_York',
    })),
    trialClasses: {
      'trial-08': [
        { id: 'class-1', element: 'Container', level: 'Novice', section: 'A' },
        { id: 'class-3', element: 'Exterior', level: 'Novice', section: 'A' },
      ],
      'trial-09': [{ id: 'class-2', element: 'Interior', level: 'Novice', section: 'A' }],
    },
  }),
}));

function entry(
  id: string,
  dogName: string,
  person: string,
  armbandNumber: string,
  classId = 'class-1',
  checkInStatus: CheckInStatus = 'no-status'
): EntryManagementEntry {
  return {
    id,
    registrationId: `reg-${person}`,
    entryNumber: armbandNumber,
    showId: 'show-1',
    dogId: `dog-${dogName}`,
    dogName,
    ownerName: person,
    ownerEmail: 'a@example.com',
    handlerName: person,
    handlerId: person,
    ownerId: person,
    classes: [
      { id, classId, name: classId, number: '1', fee: 25, status: 'entered', checkInStatus },
    ],
    totalFee: 25,
    paidAmount: 25,
    entryStatus: EntryStatus.ACCEPTED,
    paymentStatus: PaymentStatus.PAID_ONLINE,
    submittedAt: new Date('2026-07-01T09:00:00.000Z'),
    lastUpdated: new Date('2026-07-01T09:00:00.000Z'),
    armbandNumber,
  };
}

const ENTRIES = [
  entry('e1', 'Poppy', 'Alice Martin', '114'),
  entry('e2', 'Pip', 'Alice Martin', '115'),
  entry('e3', 'Biscuit', 'Bea Moss', '208'),
];

function renderDesk(entries = ENTRIES) {
  return render(<StoredRowsDesk initial={entries} reRead={() => Promise.resolve()} />);
}

const search = () => screen.getByPlaceholderText('Search name, dog, armband');
const progress = () => screen.getByTestId('check-in-progress');
const list = () => screen.getByRole('list', { name: 'Exhibitors' });

/** What each run holds on the device, which Undo reads instead of the screen. */
const stored = new Map<string, string>();

describe('split-pane Check-in desk', () => {
  beforeEach(() => {
    h.width = 1200;
    resetReplica();
    h.updateReplicatedCheckInStatus.mockReset();
    h.updateReplicatedCheckInStatus.mockImplementation(async (id: string, status: string) => {
      writeReplicaRow(id, { entryStatus: 'confirmed', checkInStatus: status });
      stored.set(id, status);
      return null;
    });
    stored.clear();
    h.readStoredCheckInFacts.mockReset();
    h.readStoredCheckInFacts.mockImplementation(async (id: string) => ({
      entryStatus: 'confirmed',
      checkInStatus: stored.get(id) ?? 'no-status',
      isScored: false,
    }));
  });

  it('shows nobody until asked, then the one search match', async () => {
    const { user } = renderDesk();
    expect(screen.getByText('Who is at the table?')).toBeInTheDocument();
    expect(progress()).toHaveTextContent('0 of 3 dogs checked in');

    await user.type(search(), '208');
    expect(screen.getByRole('region', { name: 'Bea Moss' })).toBeInTheDocument();

    await user.clear(search());
    await user.type(search(), 'm');
    expect(screen.queryByRole('region')).not.toBeInTheDocument();
  });

  it('returns to an empty, focused search once an exhibitor is done, and can undo', async () => {
    const { user } = renderDesk();
    await user.type(search(), 'alice');
    await user.click(screen.getByRole('button', { name: /^Check in both dogs/ }));

    await waitFor(() => expect(search()).toHaveValue(''));
    expect(search()).toHaveFocus();
    await waitFor(() => expect(progress()).toHaveTextContent('2 of 3 dogs checked in'));

    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(progress()).toHaveTextContent('0 of 3 dogs checked in'));
    expect(h.updateReplicatedCheckInStatus).toHaveBeenCalledWith('e1', 'no-status');
    expect(h.updateReplicatedCheckInStatus).toHaveBeenCalledWith('e2', 'no-status');
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
  });

  it('leaves a run ringside has moved on when undoing, and says so', async () => {
    const { user } = renderDesk();
    await user.type(search(), 'alice');
    await user.click(screen.getByRole('button', { name: /^Check in both dogs/ }));
    await waitFor(() => expect(progress()).toHaveTextContent('2 of 3 dogs checked in'));
    stored.set('e2', 'conflict');

    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() =>
      expect(screen.getByTestId('check-in-result')).toHaveTextContent('except 1 run changed')
    );
    expect(h.updateReplicatedCheckInStatus).toHaveBeenCalledWith('e1', 'no-status');
    expect(h.updateReplicatedCheckInStatus).not.toHaveBeenCalledWith('e2', 'no-status');
  });

  it('marks a partly checked-in exhibitor and lists the finished ones under Checked in', async () => {
    const { user } = renderDesk([
      entry('e1', 'Poppy', 'Alice Martin', '114', 'class-1', 'checked-in'),
      entry('e2', 'Pip', 'Alice Martin', '115'),
      entry('e3', 'Biscuit', 'Bea Moss', '208', 'class-1', 'checked-in'),
    ]);
    expect(within(list()).getByRole('button', { name: /^Alice Martin/ })).toHaveTextContent(
      '1 of 2'
    );

    await user.click(screen.getByRole('radio', { name: /^Checked in/ }));
    expect(within(list()).queryByRole('button', { name: /^Alice/ })).not.toBeInTheDocument();
    expect(within(list()).getByRole('button', { name: /^Bea Moss/ })).toBeInTheDocument();
  });

  it('says Checked in, Partly checked in and All checked in in full (MYK9-3701)', async () => {
    const twoRuns = entry('e2', 'Pip', 'Alice Martin', '115', 'class-1', 'checked-in');
    twoRuns.classes.push({ ...entry('e4', 'Pip', 'Alice Martin', '115').classes[0]!, id: 'e4' });
    twoRuns.classes[1]!.classId = 'class-3';
    renderDesk([twoRuns, entry('e3', 'Biscuit', 'Bea Moss', '208', 'class-1', 'checked-in')]);

    expect(within(list()).getByRole('button', { name: /^Alice Martin/ })).toHaveTextContent(
      'Partly checked in'
    );
    expect(within(list()).getByRole('button', { name: /^Bea Moss/ })).toHaveTextContent(
      'Checked in'
    );
  });

  it('says All checked in once every dog is, and names the count on a phone', async () => {
    const all = [entry('e3', 'Biscuit', 'Bea Moss', '208', 'class-1', 'checked-in')];
    h.width = 390;
    const { user } = renderDesk(all);
    expect(progress()).toHaveTextContent('All checked in');

    await user.click(within(list()).getByRole('button', { name: /^Bea Moss/ }));
    expect(screen.getByText('1 of 1 dog checked in')).toBeInTheDocument();
  });

  it('never lists a dog scored without a check-in as not checked in', async () => {
    const scored = entry('e3', 'Biscuit', 'Bea Moss', '208');
    const { user } = renderDesk([ENTRIES[0]!, { ...scored, isScored: true }]);
    await user.click(screen.getByRole('radio', { name: /^Not checked in/ }));
    expect(within(list()).queryByRole('button', { name: /^Bea Moss/ })).not.toBeInTheDocument();
    expect(within(list()).getByRole('button', { name: /^Alice Martin/ })).toBeInTheDocument();
  });

  it('offers no one-tap check-in on another day', async () => {
    const { user } = renderDesk([
      ...ENTRIES,
      entry('e4', 'Poppy', 'Alice Martin', '114', 'class-2'),
    ]);
    await user.click(screen.getByRole('button', { name: /^Today/ }));
    await user.click(screen.getByRole('button', { name: /Jul 9/ }));
    await user.click(within(list()).getByRole('button', { name: /^Alice Martin/ }));

    expect(screen.queryByRole('button', { name: /^Check in/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Back to today' }));
    await user.click(within(list()).getByRole('button', { name: /^Alice Martin/ }));
    expect(screen.getByRole('button', { name: /^Check in both dogs/ })).toBeInTheDocument();
  });

  it('keeps other days behind View all days', async () => {
    const { user } = renderDesk([
      ...ENTRIES,
      entry('e4', 'Poppy', 'Alice Martin', '114', 'class-2'),
    ]);
    await user.click(within(list()).getByRole('button', { name: /^Alice Martin/ }));
    const card = screen.getByRole('article', { name: 'Poppy' });
    expect(card).not.toHaveTextContent('Interior');
    await user.click(within(card).getByRole('button', { name: 'View all days (+1)' }));
    expect(card).toHaveTextContent('Interior');
  });

  it('keeps a searched-for exhibitor open when the screen turns narrow', async () => {
    const { user, rerender } = renderDesk();
    await user.type(search(), '208');
    h.width = 390;
    rerender(<StoredRowsDesk initial={ENTRIES} reRead={() => Promise.resolve()} />);
    expect(screen.getByRole('region', { name: 'Bea Moss' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'All exhibitors' })).toBeInTheDocument();
  });

  it('takes turns on a narrow screen, keeping the day in view', async () => {
    h.width = 390;
    const { user } = renderDesk();
    await user.click(within(list()).getByRole('button', { name: /^Bea Moss/ }));

    expect(screen.queryByRole('list', { name: 'Exhibitors' })).not.toBeInTheDocument();
    expect(screen.getByText(/^Today · /)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'All exhibitors' }));
    expect(list()).toBeInTheDocument();
  });
});
