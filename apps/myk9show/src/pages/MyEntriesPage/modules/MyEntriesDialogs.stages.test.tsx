/**
 * The dialog stages a multi-order show adds (MYK9-482, tasks 3.2, 4.1, 4.2).
 *
 * A show now renders once, so "Orders & receipts" and "Edit entry" can each be
 * asked about several orders at a time. Both answer with the SAME list stage,
 * and both still open directly when there is only one order to open — the two
 * branches are what these tests pin, along with the deep link that must keep
 * bypassing the list entirely.
 *
 * Lives beside `MyEntriesDialogs.test.tsx` rather than inside it because the
 * edit stage needs `EntryEditDialog` mocked, and a file-scoped `vi.mock` there
 * would reach the receipt tests too.
 */
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render } from '@/test/utils/testUtils';
import { formatShortCalendarDate } from '@/lib/format/dates';
import { heartlandRows, toOrders } from '@/test/fixtures/myShowsFixtures';

const { useEntryReceiptOrdersMock, refetch } = vi.hoisted(() => ({
  useEntryReceiptOrdersMock: vi.fn(),
  refetch: vi.fn(),
}));

vi.mock('@/features/payments/entryReceiptOrder', () => ({
  useEntryReceiptOrders: useEntryReceiptOrdersMock,
}));

vi.mock('@/components/entries/EntryEditDialog', () => ({
  EntryEditDialog: ({ entry }: { entry: { id: string; dogName: string } }) => (
    <div data-testid="entry-edit-dialog">Editing {entry.id}</div>
  ),
}));

vi.mock('@/features/show-presence/ShowPresenceProvider', () => ({
  ShowPresenceProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

import { CheckInDialog, EditEntryDialog, ReceiptEntryDialog } from './MyEntriesDialogs';
import { groupEntriesByShow } from './groupEntriesByShow';
import { useMyEntriesDialogs } from './useMyEntriesDialogs';
import { renderHook, act } from '@testing-library/react';

/** Heartland's three order cards: Juni+Willow, Scout, Ranger (partial refund). */
const orders = toOrders(heartlandRows());
const scoutOrder = orders.find(order => order.id === 'e-scout')!;

const IDLE_QUERY = {
  data: undefined,
  isPending: true,
  fetchStatus: 'idle',
  isError: false,
  refetch,
};

function noStripeOrders() {
  return { data: [], isPending: false, fetchStatus: 'idle', isError: false, refetch };
}

beforeEach(() => {
  vi.clearAllMocks();
  useEntryReceiptOrdersMock.mockReturnValue(IDLE_QUERY);
});

describe('ReceiptEntryDialog — the orders list stage (task 4.1)', () => {
  it('opens the receipt directly when the show has one order', () => {
    useEntryReceiptOrdersMock.mockReturnValue(noStripeOrders());

    render(
      <ReceiptEntryDialog
        dialog={{ open: true, entry: null, orders: [scoutOrder], moneyKind: 'balance-due' }}
        user={null}
        onClose={vi.fn()}
      />
    );

    expect(screen.getByText('Entry Receipt')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Receipts' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Back to orders' })).not.toBeInTheDocument();
  });

  it('lists every order by dog, classes and date — never an id fragment', () => {
    render(
      <ReceiptEntryDialog
        dialog={{ open: true, entry: null, orders: orders, moneyKind: 'balance-due' }}
        user={null}
        onClose={vi.fn()}
      />
    );

    // The list stage renders without a payment query: nothing here needs Stripe.
    expect(screen.getByRole('heading', { name: 'Receipts' })).toBeInTheDocument();
    const rows = screen.getAllByRole('listitem');
    expect(rows).toHaveLength(3);
    // MYK9-631 AC4: dogs · classes · date. Never a confirmation number and
    // never an 8-hex slice of a UUID — 63 of the seeded exhibitor's 65 rows
    // read the SAME fragment, so it disambiguated nothing.
    // `submittedAt` is an INSTANT, so its calendar day depends on the runner's
    // zone (CI runs in UTC; this Mac in Chicago). Expect what the row's own
    // formatter renders, not a hard-coded day.
    const submitted = formatShortCalendarDate(orders[0].submittedAt);
    // MYK9-3880: each class also carries its day and trial, and says which
    // dog runs it when the order has more than one.
    expect(within(rows[0]).getByRole('button')).toHaveAccessibleName(
      new RegExp(
        `^Receipt for Juni, Willow · Juni: Exterior Excellent · Sat, Oct 24 · Trial 1; ` +
          `Willow: Interior Advanced · Sat, Oct 24 · Trial 1; ` +
          `Willow: Container Novice A · Sat, Oct 24 · Trial 2 · entered ${submitted}`
      )
    );
    expect(within(rows[1]).getByRole('button')).toHaveAccessibleName(
      new RegExp(
        `^Receipt for Scout · Container Novice A · Sat, Oct 24 · Trial 1; ` +
          `Interior Novice B · Sun, Oct 25 · Trial 3 · entered ${submitted}`
      )
    );
    // The same lines are on screen, not only in the accessible name.
    for (const line of [
      'Juni: Exterior Excellent · Sat, Oct 24 · Trial 1',
      'Willow: Interior Advanced · Sat, Oct 24 · Trial 1',
      'Willow: Container Novice A · Sat, Oct 24 · Trial 2',
    ]) {
      expect(within(rows[0]).getByText(line)).toBeInTheDocument();
    }
    for (const line of [
      'Container Novice A · Sat, Oct 24 · Trial 1',
      'Interior Novice B · Sun, Oct 25 · Trial 3',
    ]) {
      expect(within(rows[1]).getByText(line)).toBeInTheDocument();
    }
    expect(screen.queryByText(/HSC-100/)).not.toBeInTheDocument();
    // Money in words, no chip: exhibitor-money-on-exception.
    // MYK9-3307: the row states money in words only; the order total it used
    // to print could count classes nobody owes or paid.
    expect(within(rows[1]).getByText('Paid')).toBeInTheDocument();
    expect(within(rows[1]).queryByText('$50.00')).not.toBeInTheDocument();
    // Ranger's order carries a partial refund, noted beneath its own row.
    expect(
      within(rows[2]).getByText('Partial refund of $15.00 on Oct 8, 2026')
    ).toBeInTheDocument();
    expect(screen.queryByText('Entry Receipt')).not.toBeInTheDocument();
  });

  it('opens the picked order’s receipt and offers a way back to the list', async () => {
    const user = userEvent.setup();
    useEntryReceiptOrdersMock.mockReturnValue(noStripeOrders());

    render(
      <ReceiptEntryDialog
        dialog={{ open: true, entry: null, orders: orders, moneyKind: 'balance-due' }}
        user={null}
        onClose={vi.fn()}
      />
    );
    await user.click(screen.getByRole('button', { name: /Receipt for Scout/ }));

    expect(screen.getByText('Entry Receipt')).toBeInTheDocument();
    expect(screen.getByText('Container Novice A')).toBeInTheDocument();
    expect(screen.queryByText('Exterior Excellent')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Back to orders' }));
    expect(screen.getByRole('heading', { name: 'Receipts' })).toBeInTheDocument();
  });

  it('still opens the order the ?orderId= deep link names, skipping the list', () => {
    // My Payments' Receipt link lands here with the order in the URL. It must
    // resolve straight to the card that paid for it, however many were passed.
    useEntryReceiptOrdersMock.mockReturnValue({
      data: [
        {
          id: 'order-scout',
          createdAt: '2026-09-02T12:00:00Z',
          paidOn: '2026-09-02T12:00:00Z',
          amountCents: 5500,
          currency: 'usd',
          reference: 'pi_scout',
          status: 'succeeded',
          entryIds: ['c-scout-1', 'c-scout-2'],
          entrySubtotalCents: 5000,
          platformFeeCents: 500,
          refundedCents: 0,
          makeWholeRefundedCents: 0,
          refundedAt: null,
          entryRefundedCents: 0,
        },
      ],
      isPending: false,
      fetchStatus: 'idle',
      isError: false,
      refetch,
    });

    render(
      <ReceiptEntryDialog
        dialog={{ open: true, entry: null, orders: orders, moneyKind: 'balance-due' }}
        user={null}
        onClose={vi.fn()}
      />,
      { initialRoute: '/exhibitor/entries?orderId=order-scout' }
    );

    expect(screen.queryByRole('heading', { name: 'Receipts' })).not.toBeInTheDocument();
    expect(screen.getByText('Entry Receipt')).toBeInTheDocument();
    // MYK9-631 Q7: the receipt no longer prints the order id, so the amount is
    // what proves the deep link resolved to THAT payment.
    expect(screen.queryByText('order-scout')).not.toBeInTheDocument();
    expect(screen.getByText('$55.00')).toBeInTheDocument();
  });
});

describe('EditEntryDialog — one editable order opens directly (task 4.2)', () => {
  it('skips the picker for a single editable order', () => {
    render(
      <EditEntryDialog
        dialog={{ open: true, entry: null, orders: [scoutOrder] }}
        onClose={vi.fn()}
        onUpdate={vi.fn()}
      />
    );

    expect(screen.getByTestId('entry-edit-dialog')).toHaveTextContent('Editing e-scout');
    expect(screen.queryByText('Which entry do you want to change?')).not.toBeInTheDocument();
  });

  it('picks between several editable orders first, stating no money', async () => {
    const user = userEvent.setup();

    render(
      <EditEntryDialog
        dialog={{ open: true, entry: null, orders: orders }}
        onClose={vi.fn()}
        onUpdate={vi.fn()}
      />
    );

    expect(screen.getByText('Which entry do you want to change?')).toBeInTheDocument();
    // Editing is not a money act, so the edit picker states no amount at all.
    expect(screen.queryByText('$50.00')).not.toBeInTheDocument();
    expect(screen.queryByText(/Partial refund/)).not.toBeInTheDocument();
    expect(screen.queryByTestId('entry-edit-dialog')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Change Ranger/ }));

    expect(screen.getByTestId('entry-edit-dialog')).toHaveTextContent('Editing e-ranger');
  });
});

describe('useMyEntriesDialogs — a list of one is just that one', () => {
  it('unwraps a one-order array for both order-scoped dialogs', () => {
    const { result } = renderHook(() =>
      useMyEntriesDialogs({
        updateEntryCheckIn: vi.fn(() => Promise.resolve()),
        refreshEntries: vi.fn(() => Promise.resolve()),
      })
    );

    act(() => result.current.openReceipt([scoutOrder], 'settled'));
    expect(result.current.receiptDialog).toEqual({
      open: true,
      entry: scoutOrder,
      moneyKind: 'settled',
    });

    act(() => result.current.openEdit([scoutOrder]));
    expect(result.current.editDialog).toEqual({ open: true, entry: scoutOrder });

    act(() => result.current.openReceipt(orders, 'settled'));
    expect(result.current.receiptDialog).toEqual({
      open: true,
      entry: null,
      orders,
      moneyKind: 'settled',
    });

    act(() => result.current.openEdit(orders));
    expect(result.current.editDialog).toEqual({ open: true, entry: null, orders });
  });

  it('opens nothing when there is no order to open', () => {
    const { result } = renderHook(() =>
      useMyEntriesDialogs({
        updateEntryCheckIn: vi.fn(() => Promise.resolve()),
        refreshEntries: vi.fn(() => Promise.resolve()),
      })
    );

    act(() => result.current.openReceipt([], 'settled'));
    expect(result.current.receiptDialog.open).toBe(false);
  });
});

describe('CheckInDialog — "change" preselects the status the class already has', () => {
  it('opens on the current status rather than defaulting to no-status', () => {
    // The dog card's "change" link calls `openCheckIn(order, cls)`; this is the
    // state that produces, rendered. Willow's Interior Advanced is at the gate,
    // so the dialog must open showing "At Gate" — a dialog that defaulted to
    // no-status would silently offer to undo the check-in.
    const group = groupEntriesByShow(orders)[0];
    const willow = group.dogs.find(dog => dog.dogName === 'Willow')!;
    const atGate = willow.classes.find(cls => cls.id === 'c-willow-1')!;
    const order = orders.find(entry => entry.id === atGate.orderId)!;

    const { result } = renderHook(() =>
      useMyEntriesDialogs({
        updateEntryCheckIn: vi.fn(() => Promise.resolve()),
        refreshEntries: vi.fn(() => Promise.resolve()),
      })
    );
    act(() => result.current.openCheckIn(order, atGate));

    render(
      <CheckInDialog
        dialog={result.current.checkInDialog}
        user={{ email: 'handler@example.com' }}
        onClose={vi.fn()}
        onUpdateStatus={vi.fn(() => Promise.resolve())}
      />
    );

    // Exactly one option is selected, and it is the one the class already
    // carries. Asserted through `aria-checked` rather than a name match: two of
    // the exhibitor labels contain the words "checked in".
    const selected = screen
      .getAllByRole('radio')
      .filter(radio => radio.getAttribute('aria-checked') === 'true');
    expect(selected).toHaveLength(1);
    expect(selected[0]).toHaveAttribute('aria-labelledby', 'at-gate-label');
    // And the header states it too, so the preselection is not the only tell.
    expect(screen.getByText('Current Status').parentElement).toHaveTextContent(/at gate/i);
  });
});
