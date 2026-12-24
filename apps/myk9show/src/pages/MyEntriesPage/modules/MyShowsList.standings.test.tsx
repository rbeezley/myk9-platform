/**
 * MYK9-3433 step 5: a wait-list place sits in its show's row on My Shows. A show the exhibitor
 * only waits for gets its own upcoming row, in date order, and a `?waitlistOffer=` link opens the
 * row that holds the place it names.
 */
import { describe, it, expect, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { render } from '@/test/utils/testUtils';
import { day, makeClass, makeRow, NOW, toOrders } from '@/test/fixtures/myShowsFixtures';
import type { WaitListEntry } from '@/types/waitlist-types';
import { MyShowsList, type MyShowsListProps } from './MyShowsList';
import type { WaitlistActions } from './useWaitlistActions';
import type { DrawRequestsState } from './useDrawRequests';
import type { DrawRequestLine } from './drawRequestsRead';

function showRow(id: string, name: string, dog: string, start: string) {
  return makeRow({
    id: `e-${id}`,
    registrationId: `r-${id}`,
    showId: `show-${id}`,
    showName: name,
    showDate: day(start),
    showEndDate: day(start),
    dogId: `dog-${dog}`,
    dogName: dog,
    classes: [
      makeClass({
        id: `c-${id}`,
        classId: `class-${id}`,
        name: `${name} Container`,
        trialDate: day(start),
      }),
    ],
  });
}

function place(overrides: Partial<WaitListEntry>): WaitListEntry {
  return {
    id: 'wl-1',
    classId: 'class-x',
    className: 'Exterior Novice B',
    showName: 'Early Trial',
    showId: 'show-early',
    exhibitorId: 'exhibitor-1',
    exhibitorName: 'Ada Handler',
    dogId: null,
    dogName: 'Ranger',
    handlerId: null,
    position: 2,
    status: 'waiting',
    joinedVia: 'online',
    offeredAt: null,
    offerExpiresAt: null,
    trialDate: '2026-11-07',
    promotedEntryId: null,
    createdAt: '2026-10-01T10:00:00.000Z',
    ...overrides,
  };
}

const actions: WaitlistActions = {
  now: NOW,
  onWithdraw: vi.fn(),
  isWithdrawing: false,
  onStartPayment: vi.fn(),
  onDecline: vi.fn(),
  payingEntryId: null,
  decliningOfferId: null,
  paymentError: null,
  paymentErrorOfferId: null,
  declineError: null,
  declineErrorOfferId: null,
};

function drawLine(overrides: Partial<DrawRequestLine>): DrawRequestLine {
  return {
    id: 'r1',
    status: 'requested',
    dogName: 'Juno',
    className: 'Interior Novice',
    trialName: 'Sat',
    offerStatus: null,
    showName: 'Late Trial',
    unsuccessful: false,
    showId: 'show-late',
    trialDate: '2026-12-12',
    ...overrides,
  };
}

const draws = (lines: DrawRequestLine[]): DrawRequestsState => ({
  exhibitorId: 'exhibitor-1',
  lines,
  unavailable: false,
  mayHaveRequests: lines.length > 0,
  retry: vi.fn(),
});

function renderList(
  places: WaitListEntry[],
  route = '/exhibitor/entries',
  drawRequests?: DrawRequestsState
) {
  const props: MyShowsListProps = {
    filteredEntries: toOrders([
      showRow('early', 'Early Trial', 'Biscuit', '2026-11-07'),
      showRow('late', 'Late Trial', 'Nova', '2026-12-12'),
    ]),
    source: 'confirmed',
    seenResultReleaseKeys: new Set<string>(),
    now: NOW,
    onCheckInDay: vi.fn(),
    onOpenCheckIn: vi.fn(),
    onOpenEdit: vi.fn(),
    onOpenReceipts: vi.fn(),
    onLeaveClass: vi.fn(),
    waitlistPlaces: places,
    waitlistActions: actions,
    drawRequests,
  };
  return render(<MyShowsList {...props} />, { initialRoute: route });
}

const rowTriggers = () => screen.getAllByTestId('my-show-row-trigger');

describe('Wait-list places in show rows (MYK9-3433 step 5)', () => {
  it('lists a place inside its show row, which says a dog is on a wait list', async () => {
    const user = userEvent.setup();
    renderList([place({})]);

    const early = screen.getByRole('button', { name: 'Early Trial' });
    expect(early).toHaveAccessibleDescription(/On a waitlist/);
    expect(screen.getByRole('button', { name: 'Late Trial' })).not.toHaveAccessibleDescription(
      /On a waitlist/
    );
    expect(screen.queryByRole('region', { name: /waitlist offer for Ranger/i })).toBeNull();

    await user.click(early);
    const found = await screen.findByRole('region', { name: /waitlist offer for Ranger/i });
    expect(found).toHaveTextContent('Ranger: #2 on the waitlist for Exterior Novice B');
    expect(screen.getByRole('button', { name: /^Leave the waitlist for Ranger/ })).toBeEnabled();
    expect(screen.queryByTestId('standing-only-show-row')).toBeNull();
  });

  it('gives a show the dogs only wait for its own row, in date order, that opens in place', async () => {
    const user = userEvent.setup();
    renderList([
      place({ id: 'wl-2', showId: 'show-mid', showName: 'Middle Trial', trialDate: '2026-11-21' }),
    ]);

    expect(rowTriggers().map(trigger => trigger.textContent)).toEqual([
      expect.stringContaining('Early Trial'),
      expect.stringContaining('Middle Trial'),
      expect.stringContaining('Late Trial'),
    ]);
    const row = screen.getByTestId('standing-only-show-row');
    await user.click(within(row).getByRole('button', { name: 'Middle Trial' }));
    expect(
      await within(row).findByRole('region', { name: /waitlist offer for Ranger/i })
    ).toBeInTheDocument();
    expect(within(row).getByRole('link', { name: 'Show page for Middle Trial' })).toHaveAttribute(
      'href',
      '/shows/show-mid'
    );
  });

  it('opens the row holding the place a link names, and no other', async () => {
    renderList([place({ id: 'wl-3', status: 'expired' })], '/exhibitor/entries?waitlistOffer=wl-3');

    const found = await screen.findByRole('region', { name: /waitlist offer for Ranger/i });
    expect(found).toHaveTextContent('This offer has expired.');
    // The row does not claim a waitlist place that the offer inside it says has ended.
    expect(screen.getByRole('button', { name: 'Early Trial' })).not.toHaveAccessibleDescription(
      /On a waitlist/
    );
    expect(screen.getByRole('button', { name: 'Late Trial' })).toHaveAttribute(
      'aria-expanded',
      'false'
    );
  });

  it('shows the only row a waiting exhibitor has, opened', () => {
    render(
      <MyShowsList
        filteredEntries={[]}
        source="confirmed"
        seenResultReleaseKeys={new Set<string>()}
        now={NOW}
        onCheckInDay={vi.fn()}
        onOpenCheckIn={vi.fn()}
        onOpenEdit={vi.fn()}
        onOpenReceipts={vi.fn()}
        onLeaveClass={vi.fn()}
        emptyState={<p>No entries yet</p>}
        waitlistPlaces={[place({ showId: null, showName: 'Show not published' })]}
        waitlistActions={actions}
      />
    );
    expect(screen.queryByText('No entries yet')).toBeNull();
    expect(screen.getByRole('region', { name: /waitlist offer for Ranger/i })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /^Show page/ })).toBeNull();
  });

  it('lists a draw entry in its show row, which says the dog is in a random draw', async () => {
    const user = userEvent.setup();
    renderList([], '/exhibitor/entries', draws([drawLine({})]));

    const late = screen.getByRole('button', { name: 'Late Trial' });
    expect(late).toHaveAccessibleDescription(/In a random draw/);
    await user.click(late);
    expect(
      await screen.findByRole('button', {
        name: 'Withdraw Juno from the draw for Interior Novice, Sat',
      })
    ).toBeEnabled();
    expect(screen.getByText(/Nothing is charged unless you are drawn in/)).toBeInTheDocument();
  });

  it('files a draw-only show whose day has passed under Past shows', () => {
    renderList(
      [],
      '/exhibitor/entries',
      draws([
        drawLine({
          id: 'r9',
          status: 'waitlisted',
          showId: 'show-old',
          showName: 'Old Trial',
          trialDate: '2026-09-05',
        }),
      ])
    );
    expect(screen.getByRole('button', { name: /^1 show\b/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Old Trial' })).toBeNull();
  });

  it('orders past shows most recent first, entered or only drawn for', async () => {
    const user = userEvent.setup();
    render(
      <MyShowsList
        filteredEntries={toOrders([showRow('past', 'Entered Past', 'Pepper', '2026-09-12')])}
        source="confirmed"
        seenResultReleaseKeys={new Set<string>()}
        now={NOW}
        onCheckInDay={vi.fn()}
        onOpenCheckIn={vi.fn()}
        onOpenEdit={vi.fn()}
        onOpenReceipts={vi.fn()}
        onLeaveClass={vi.fn()}
        drawRequests={draws([
          drawLine({
            id: 'a',
            status: 'waitlisted',
            showId: 'old',
            showName: 'Old Trial',
            trialDate: '2026-09-05',
          }),
          drawLine({
            id: 'b',
            status: 'unplaced',
            showId: 'newer',
            showName: 'Newer Trial',
            trialDate: '2026-10-01',
          }),
        ])}
      />
    );
    const past = screen.getByRole('button', { name: /^3 shows\b/ });
    if (past.getAttribute('aria-expanded') !== 'true') await user.click(past);
    // The rows only: the collapsed summary names the latest entered show too.
    const text =
      screen.getByRole('region', { name: 'Past shows' }).querySelector('ul')?.textContent ?? '';
    const order = ['Newer Trial', 'Entered Past', 'Old Trial'].map(name => text.indexOf(name));
    expect(order.every(index => index >= 0)).toBe(true);
    expect([...order].sort((x, y) => x - y)).toEqual(order);
  });

  it('says the places are still being read rather than showing an empty list', () => {
    render(
      <MyShowsList
        filteredEntries={[]}
        source="confirmed"
        seenResultReleaseKeys={new Set<string>()}
        now={NOW}
        onCheckInDay={vi.fn()}
        onOpenCheckIn={vi.fn()}
        onOpenEdit={vi.fn()}
        onOpenReceipts={vi.fn()}
        onLeaveClass={vi.fn()}
        emptyState={null}
        waitlistPlaces={[]}
        waitlistActions={actions}
        waitlistLoading
      />
    );
    expect(screen.getByRole('status')).toHaveTextContent('Checking your waitlist places.');
  });
});
