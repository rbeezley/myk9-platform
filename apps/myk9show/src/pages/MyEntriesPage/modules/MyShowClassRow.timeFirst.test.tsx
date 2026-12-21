/**
 * MYK9-2988: a class row leads with day and time, groups the running order with the check-in
 * state, and keeps change, requirements and withdraw as a separate, labelled secondary line.
 */
import { findClassOption } from './classDoor.testHelpers';
import { describe, it, expect, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { render } from '@/test/utils/testUtils';
import { day, makeClass, makeRow, NOW, toOrders } from '@/test/fixtures/myShowsFixtures';
import { MyShowsList } from './MyShowsList';

vi.mock('@/services/replication', () => ({
  replicatedShowsTable: {
    getShowById: () => Promise.resolve({ usesDeviceScoring: false }),
    subscribe: vi.fn(() => vi.fn()),
  },
  replicatedTrialsTable: {
    getTrialsByShow: () => Promise.resolve([{ id: 'trial-1' }]),
    getTrialById: vi.fn().mockResolvedValue(null),
  },
  replicatedClassesTable: {
    getClassesByTrial: () => Promise.resolve([{ id: 'class-1', scoresOnPaper: false }]),
    getClassById: vi.fn().mockResolvedValue(null),
    subscribe: vi.fn(() => vi.fn()),
  },
}));

function renderRows(classes: ReturnType<typeof makeClass>[]) {
  return render(
    <MyShowsList
      filteredEntries={toOrders([makeRow({ classes })])}
      source="confirmed"
      seenResultReleaseKeys={new Set<string>()}
      now={NOW}
      selectedStatus="any"
      allOrders={toOrders([makeRow({ classes })])}
      selfCheckinByClassId={{}}
      onCheckInDay={vi.fn()}
      onOpenCheckIn={vi.fn()}
      onOpenEdit={vi.fn()}
      onLeaveClass={vi.fn()}
      onOpenReceipts={vi.fn()}
    />
  );
}

describe('MyShowClassRow time-first layout', () => {
  it('leads with day and time, in the when column, so repeated class names differ', async () => {
    renderRows([
      makeClass({
        id: 'a',
        classId: 'class-1',
        name: 'Container 1',
        trialDate: day('2026-10-25'),
        startTime: '9:15 AM',
        runOrder: 4,
      }),
      makeClass({
        id: 'b',
        classId: 'class-1',
        name: 'Container 1',
        trialDate: day('2026-10-26'),
        startTime: '9:15 AM',
        runOrder: 2,
      }),
    ]);
    const whens = await screen.findAllByText(/^Sun, Oct 25 · 9:15 AM$|^Mon, Oct 26 · 9:15 AM$/);
    expect(whens).toHaveLength(2);
    for (const w of whens) expect(w.closest('.myk9-entries-class-when')).not.toBeNull();
  });

  it('says "Time not posted" for a dated class with no start time', async () => {
    renderRows([
      makeClass({
        id: 'a',
        classId: 'class-1',
        trialDate: day('2026-10-25'),
        startTime: undefined,
      }),
    ]);
    expect(await screen.findByText('Time not posted')).toBeInTheDocument();
  });

  it('puts the running order with the status, and the secondary verbs in their own labelled menu', async () => {
    renderRows([
      makeClass({ id: 'a', classId: 'class-1', trialDate: day('2026-10-25'), runOrder: 5 }),
    ]);
    const order = await screen.findByTestId('class-row-running-order');
    expect(order).toHaveTextContent('Running order 5');
    expect(order.closest('.myk9-entries-class-status')).not.toBeNull();
    const row = order.closest('.myk9-entries-class-row') as HTMLElement;
    const tools = row.querySelector('.myk9-entries-class-options') as HTMLElement;
    const options = within(tools).getByRole('button', { name: /^Options for / });
    expect(options).toHaveTextContent('Options');
    const user = userEvent.setup();
    expect(await findClassOption(user, options, /Requirements for/)).toHaveTextContent(
      'Requirements'
    );
    expect(
      screen.getByRole('menuitem', { name: /^Change or leave this class:/ })
    ).toHaveTextContent('Change or leave this class');
    expect(within(tools).queryByTestId('class-row-running-order')).toBeNull();
  });
});
