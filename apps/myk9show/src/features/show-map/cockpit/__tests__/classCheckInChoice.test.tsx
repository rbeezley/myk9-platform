import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { render } from '@/test/utils/testUtils';
import { ClassEntriesTable } from '../FocusedClassEntries';
import type { CockpitLifecycle } from '../secretaryCockpitTypes';
import type { SecretaryCockpitClassEntry } from '../cockpitClassEntries';
import { useCheckInDismissalStore } from '../checkInDismissalStore';
import { queueFor } from './queueFixture';

/*
 * MYK9-2829: a class that has not started asks "N dogs aren't checked in" at the top of its panel,
 * and answers it with the Check-in desk's own write. These run the real table, hook and desk
 * actions; only the replicated write and the connectivity flag are faked.
 */
const h = vi.hoisted(() => ({
  write: vi.fn(),
  read: vi.fn(),
  online: true,
  // The replica: what each entry holds right now, whatever the screen last showed.
  stored: new Map<string, string>(),
  // Entries the replica holds as scored, by id.
  scored: new Set<string>(),
}));
vi.mock('@/services/show-day/checkInStatus', () => ({
  updateReplicatedCheckInStatus: h.write,
  readStoredCheckInFacts: h.read,
}));
vi.mock('@/hooks/useNetworkStatus', async importOriginal => ({
  ...(await importOriginal<typeof import('@/hooks/useNetworkStatus')>()),
  useIsOnline: () => h.online,
}));
vi.mock('../useRunOrderPlacement', () => ({
  useRunOrderPlacement: () => ({ waitingIds: null, isError: false, retry: vi.fn() }),
}));

function entry(
  id: string,
  armband: string,
  dogName: string,
  over: Partial<SecretaryCockpitClassEntry> = {}
): SecretaryCockpitClassEntry {
  return {
    nodeId: `entry:${id}`,
    queue: queueFor(`entry:${id}`, armband, 'waiting'),
    entryId: id,
    armband,
    dogName,
    handler: 'Dana Whitfield',
    checkInValue: 'no-status',
    deskEditable: true,
    lockedReason: null,
    state: 'waiting',
    counted: true,
    notCheckedIn: true,
    place: 1,
    result: null,
    ...over,
  };
}

const bella = entry('e1', '101', 'Bella');
const ranger = entry('e2', '104', 'Ranger');
const juniper = entry('e3', '109', 'Juniper');
const waiting = [bella, ranger, juniper];

function table(
  entries: readonly SecretaryCockpitClassEntry[],
  { canChange = true, lifecycle = 'not-started' as CockpitLifecycle } = {}
) {
  return (
    <ClassEntriesTable
      entries={entries}
      className="Container Novice A"
      canChangeCheckIn={canChange}
      rowMenu={{
        actions: new Map(),
        showId: 'show-1',
        classId: 'class-1',
        trialId: 'trial-1',
        classLifecycle: lifecycle,
        onCommand: vi.fn(),
      }}
    />
  );
}

const checkedIn = (e: SecretaryCockpitClassEntry) =>
  ({ ...e, checkInValue: 'checked-in', notCheckedIn: false }) as SecretaryCockpitClassEntry;

describe('the check-in question on a class that has not started (MYK9-2829)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.online = true;
    h.stored.clear();
    h.scored.clear();
    useCheckInDismissalStore.getState().reset();
    h.write.mockImplementation(async (id: string, status: string) => {
      h.stored.set(id, status);
      return null;
    });
    h.read.mockImplementation(async (id: string) => ({
      checkInStatus: h.stored.get(id) ?? 'no-status',
      entryStatus: 'accepted',
      isScored: h.scored.has(id),
    }));
  });

  it('names the waiting dogs and lists the choices, the recommended one first', () => {
    render(table(waiting));
    const card = screen.getByTestId('class-check-in-choice');
    expect(within(card).getByText("3 dogs aren't checked in")).toBeInTheDocument();
    expect(within(card).getByText('Bella, Ranger, Juniper.')).toBeInTheDocument();
    const labels = within(card)
      .getAllByRole('button')
      .map(button => button.textContent);
    expect(labels).toEqual(["Pick who's here", 'All 3 are here', 'Not now']);
    expect(within(card).getByRole('link', { name: 'Open Check-in desk' })).toHaveAttribute(
      'href',
      expect.stringContaining('/shows/show-1')
    );
  });

  it('"All 3 are here" checks in every waiting dog, then offers Undo', async () => {
    render(table(waiting));
    await userEvent.click(screen.getByRole('button', { name: 'All 3 are here' }));

    expect(h.write.mock.calls).toEqual([
      ['e1', 'checked-in'],
      ['e2', 'checked-in'],
      ['e3', 'checked-in'],
    ]);
    expect(await screen.findByText('3 dogs checked in.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument();
  });

  it('"Pick who\'s here" checks in only the dogs ticked', async () => {
    render(table(waiting));
    await userEvent.click(screen.getByRole('button', { name: "Pick who's here" }));
    expect(screen.getByRole('button', { name: 'Check in' })).toBeDisabled();

    await userEvent.click(screen.getByRole('checkbox', { name: 'Bella' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Juniper' }));
    await userEvent.click(screen.getByRole('button', { name: 'Check in 2 dogs' }));

    expect(h.write.mock.calls).toEqual([
      ['e1', 'checked-in'],
      ['e3', 'checked-in'],
    ]);
  });

  it('"Tick all" ticks every waiting dog', async () => {
    render(table(waiting));
    await userEvent.click(screen.getByRole('button', { name: "Pick who's here" }));
    await userEvent.click(screen.getByRole('button', { name: 'Tick all 3' }));
    expect(screen.getByRole('button', { name: 'Check in 3 dogs' })).toBeEnabled();
  });

  it('Undo puts back only the dogs the replica still holds as checked in', async () => {
    render(table(waiting));
    await userEvent.click(screen.getByRole('button', { name: 'All 3 are here' }));
    await screen.findByText('3 dogs checked in.');
    h.write.mockClear();

    // The screen has not caught up: it still shows all three as not checked in. In the replica
    // Juniper has since gone in the ring and another steward set Ranger to Conflict.
    h.stored.set('e3', 'in-ring');
    h.stored.set('e2', 'conflict');
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));

    expect(h.write.mock.calls).toEqual([['e1', 'no-status']]);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull());
  });

  it('leaves out a dog the desk cannot change and says so', () => {
    render(table([bella, { ...ranger, deskEditable: false, lockedReason: 'Scored' }]));
    const card = screen.getByTestId('class-check-in-choice');
    expect(within(card).getByText("1 dog isn't checked in")).toBeInTheDocument();
    expect(within(card).getByText("Bella. 1 can't be changed here.")).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Check in this dog' })).toBeInTheDocument();
  });

  it('says one failure once, beside the card, and keeps the question for a retry', async () => {
    h.write.mockImplementation(async (id: string) => {
      if (id === 'e2') throw new Error('boom');
      return null;
    });
    render(table(waiting));
    await userEvent.click(screen.getByRole('button', { name: 'All 3 are here' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Checked in 2 of 3 for Container Novice A.');
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.getByText('2 dogs checked in.')).toBeInTheDocument();
  });

  it('reads as saved on the device, with no error, while offline', async () => {
    h.online = false;
    render(table(waiting));
    await userEvent.click(screen.getByRole('button', { name: 'All 3 are here' }));

    expect(
      await screen.findByText(/Saved on this device\. It sends itself when you.re back online\./)
    ).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('"Not now" puts the question away for the class', async () => {
    const { rerender } = render(table(waiting));
    await userEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(screen.queryByTestId('class-check-in-choice')).toBeNull();
    rerender(table(waiting));
    expect(screen.queryByTestId('class-check-in-choice')).toBeNull();
  });

  it('is not shown to someone who cannot change check-in, or once the class is under way', () => {
    const { rerender } = render(table(waiting, { canChange: false }));
    expect(screen.queryByTestId('class-check-in-choice')).toBeNull();
    rerender(table(waiting, { lifecycle: 'in-progress' }));
    expect(screen.queryByTestId('class-check-in-choice')).toBeNull();
  });

  it('is not shown when nobody is waiting', () => {
    render(table([checkedIn(bella)]));
    expect(screen.queryByTestId('class-check-in-choice')).toBeNull();
  });

  it('Undo works before the entries re-read arrives: the dogs still read as not checked in', async () => {
    render(table(waiting));
    await userEvent.click(screen.getByRole('button', { name: 'All 3 are here' }));
    await screen.findByText('3 dogs checked in.');
    h.write.mockClear();

    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));

    expect(h.write.mock.calls).toEqual([
      ['e1', 'no-status'],
      ['e2', 'no-status'],
      ['e3', 'no-status'],
    ]);
  });

  it('keeps Undo, for the dogs that did not go back, when part of it fails', async () => {
    render(table(waiting));
    await userEvent.click(screen.getByRole('button', { name: 'All 3 are here' }));
    await screen.findByText('3 dogs checked in.');
    h.write.mockImplementation(async (id: string, status: string) => {
      if (id === 'e2') throw new Error('boom');
      h.stored.set(id, status);
      return null;
    });

    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));

    expect(await screen.findByText('1 dog checked in.')).toBeInTheDocument();
    h.write.mockClear();
    h.write.mockImplementation(async (id: string, status: string) => {
      h.stored.set(id, status);
      return null;
    });
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(h.write.mock.calls).toEqual([['e2', 'no-status']]);
  });

  it('leaves a dog alone while its own status write is still in flight', async () => {
    let finish: () => void = () => {};
    h.write.mockImplementationOnce(
      () => new Promise<null>(resolve => (finish = () => resolve(null)))
    );
    render(table(waiting));
    await userEvent.click(screen.getByRole('button', { name: /Change check-in for Bella/ }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: /^checked.in/i }));
    await waitFor(() => expect(h.write).toHaveBeenCalledWith('e1', 'checked-in'));
    h.write.mockClear();

    await userEvent.click(screen.getByRole('button', { name: 'All 3 are here' }));

    expect(h.write.mock.calls).toEqual([
      ['e2', 'checked-in'],
      ['e3', 'checked-in'],
    ]);
    finish();
  });

  it('does not carry an open tick list into another class, and keeps "Not now" across a visit to a started one', async () => {
    const other = [entry('e9', '120', 'Scout')];
    const view = (
      rows: readonly SecretaryCockpitClassEntry[],
      classId: string,
      lifecycle: CockpitLifecycle = 'not-started'
    ) => (
      <ClassEntriesTable
        entries={rows}
        className="Any class"
        canChangeCheckIn
        rowMenu={{
          actions: new Map(),
          showId: 'show-1',
          classId,
          trialId: 'trial-1',
          classLifecycle: lifecycle,
          onCommand: vi.fn(),
        }}
      />
    );
    const { rerender } = render(view(waiting, 'class-1'));
    await userEvent.click(screen.getByRole('button', { name: "Pick who's here" }));
    rerender(view(other, 'class-2'));
    expect(screen.queryByTestId('class-check-in-pick')).toBeNull();

    rerender(view(waiting, 'class-1'));
    await userEvent.click(screen.getByRole('button', { name: 'Not now' }));
    rerender(view(waiting, 'class-1', 'in-progress'));
    rerender(view(waiting, 'class-1'));
    expect(screen.queryByTestId('class-check-in-choice')).toBeNull();
  });

  it('keeps Undo offered when a dog cannot be read, rather than guessing', async () => {
    render(table(waiting));
    await userEvent.click(screen.getByRole('button', { name: 'All 3 are here' }));
    await screen.findByText('3 dogs checked in.');
    h.write.mockClear();
    h.read.mockRejectedValueOnce(new Error('replica busy'));

    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));

    expect(h.write.mock.calls).toEqual([
      ['e2', 'no-status'],
      ['e3', 'no-status'],
    ]);
    expect(await screen.findByText('1 dog checked in.')).toBeInTheDocument();
  });

  it('"Not now" outlasts the table being rebuilt, as when a completed class is visited', async () => {
    const first = render(table(waiting));
    await userEvent.click(screen.getByRole('button', { name: 'Not now' }));
    first.unmount();

    render(table(waiting));
    expect(screen.queryByTestId('class-check-in-choice')).toBeNull();
  });

  it('Undo keeps a dog that has been scored since, though its check-in status was never touched', async () => {
    render(table(waiting));
    await userEvent.click(screen.getByRole('button', { name: 'All 3 are here' }));
    await screen.findByText('3 dogs checked in.');
    h.write.mockClear();

    h.scored.add('e2');
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));

    expect(h.write.mock.calls).toEqual([
      ['e1', 'no-status'],
      ['e3', 'no-status'],
    ]);
  });
});
