/**
 * MYK9-2674 — a refund belongs to the entry it was issued for.
 *
 * A withdrawn, refunded class stays on the dog's card as its own row and says
 * what was refunded; the live class beside it says nothing about money. Rows go
 * through the real `groupEntriesByOrder` → `groupEntriesByShow` pipeline, one
 * raw row per class, as production emits them.
 */
import { describe, it, expect, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { getEntryStatusKindForDisplay } from '@/services/entryDisplay/entryDisplaySelectors';
import { mapEntryStatus } from '@/services/entryDisplay/entryStatusUiAdapter';
import { mapClassEntryStatus } from '@/utils/entryManagementUtils';
import { render } from '@/test/utils/testUtils';
import { makeClass, makeRow, NOW, day, toOrders } from '@/test/fixtures/myShowsFixtures';
import { MyShowsList, type MyShowsListProps } from './MyShowsList';
import type { MyEntry } from './my-entries-types';

function renderRows(rows: MyEntry[], source: MyShowsListProps['source'] = 'confirmed') {
  const props: MyShowsListProps = {
    filteredEntries: toOrders(rows),
    source,
    seenResultReleaseKeys: new Set<string>(),
    now: NOW,
    onCheckInDay: vi.fn(),
    onOpenCheckIn: vi.fn(),
    onOpenEdit: vi.fn(),
    onOpenReceipts: vi.fn(),
    onLeaveClass: vi.fn(),
  };
  return render(<MyShowsList {...props} />);
}

function madeupRow(
  rowId: string,
  className: string,
  rawStatus: string,
  fee: number,
  refund?: { amount: number; on: string }
): MyEntry {
  const kind = getEntryStatusKindForDisplay(rawStatus, null);
  return makeRow({
    id: rowId,
    registrationId: 'r-madeup',
    dogId: 'dog-madeup',
    dogName: 'madeup',
    armband: '7',
    entryStatus: mapEntryStatus(rawStatus),
    entryStatusKind: kind,
    ...(refund ? { refundAmount: refund.amount, refundedAt: day(refund.on) } : {}),
    classes: [
      makeClass({
        id: `c-${rowId}`,
        classId: `class-${rowId}`,
        name: className,
        fee,
        entryStatus: mapEntryStatus(rawStatus),
        entryStatusKind: kind,
        status: mapClassEntryStatus(rawStatus),
      }),
    ],
  });
}

function rowFor(className: string): HTMLElement {
  const row = screen.getByText(className).closest('.myk9-entries-class-row');
  expect(row).not.toBeNull();
  return row as HTMLElement;
}

const withdrawnRefunded = () =>
  madeupRow('sun', 'Sunday Container Novice A', 'withdrawn', 30, {
    amount: 30,
    on: '2026-12-01',
  });
const live = () => madeupRow('mon', 'Monday Interior Novice B', 'confirmed', 30);

describe('MyShowDogCard — a withdrawn, refunded class beside a live one', () => {
  it('lists the withdrawn class as its own row with its refund', () => {
    renderRows([live(), withdrawnRefunded()]);

    const row = rowFor('Sunday Container Novice A');
    expect(row).toHaveTextContent('withdrawn');
    expect(row).toHaveTextContent('Refunded $30.00 on Dec 1.');
  });

  it('says nothing about a refund next to the live class', () => {
    renderRows([live(), withdrawnRefunded()]);

    expect(rowFor('Monday Interior Novice B')).not.toHaveTextContent(/refund/i);
    // Exactly one refund sentence on the whole card, and no dog-level footer.
    expect(screen.getAllByText(/refund/i)).toHaveLength(1);
  });

  it('reads a partial refund on the withdrawn row as partial', () => {
    renderRows([
      live(),
      madeupRow('sun', 'Sunday Container Novice A', 'withdrawn', 30, {
        amount: 15,
        on: '2026-12-01',
      }),
    ]);

    expect(rowFor('Sunday Container Novice A')).toHaveTextContent(
      'Partial refund of $15.00 issued Dec 1.'
    );
  });

  it('keeps a refund on a still-live entry under the dog, not on a withdrawn row', () => {
    renderRows([
      madeupRow('mon', 'Monday Interior Novice B', 'confirmed', 30, {
        amount: 10,
        on: '2026-12-01',
      }),
      madeupRow('sun', 'Sunday Container Novice A', 'withdrawn', 30),
    ]);

    expect(rowFor('Sunday Container Novice A')).not.toHaveTextContent(/refund/i);
    expect(screen.getByText('Partial refund of $10.00 issued Dec 1.')).toBeInTheDocument();
  });

  it('calls a full refund of the live class full, not partial, beside a refunded withdrawn row', () => {
    renderRows([
      madeupRow('mon', 'Monday Interior Novice B', 'confirmed', 30, {
        amount: 30,
        on: '2026-12-01',
      }),
      withdrawnRefunded(),
    ]);

    expect(rowFor('Sunday Container Novice A')).toHaveTextContent('Refunded $30.00 on Dec 1.');
    expect(screen.getByText('Refunded $30.00 on Dec 1.', { selector: 'p' })).toBeInTheDocument();
    expect(screen.queryByText(/Partial refund/)).not.toBeInTheDocument();
  });

  it('notes a refunded day-of pull on the pulled row, not under the dog', () => {
    const pulled = madeupRow('sun', 'Sunday Container Novice A', 'confirmed', 30, {
      amount: 30,
      on: '2026-12-01',
    });
    pulled.classes = [{ ...pulled.classes[0], checkInStatus: 'pulled' }];
    renderRows([live(), pulled]);

    const row = rowFor('Sunday Container Novice A');
    expect(row).toHaveTextContent(/pulled/i);
    expect(row).toHaveTextContent('Refunded $30.00 on Dec 1.');
    expect(rowFor('Monday Interior Novice B')).not.toHaveTextContent(/refund/i);
    expect(screen.getAllByText(/refund/i)).toHaveLength(1);
  });

  // A check-in change updates the grouped dog's classes in place (updateEntryCheckIn)
  // and nothing else; both notes must follow it with no reload.
  function renderOrders(orders: MyEntry[]) {
    return render(
      <MyShowsList
        filteredEntries={orders}
        source="confirmed"
        seenResultReleaseKeys={new Set<string>()}
        now={NOW}
        onCheckInDay={vi.fn()}
        onOpenCheckIn={vi.fn()}
        onOpenEdit={vi.fn()}
        onOpenReceipts={vi.fn()}
        onLeaveClass={vi.fn()}
      />
    );
  }

  function withCheckIn(orders: MyEntry[], classId: string, checkInStatus: 'pulled' | undefined) {
    return orders.map(order => ({
      ...order,
      dogs: order.dogs.map(dog => ({
        ...dog,
        classes: dog.classes.map(cls => (cls.id === classId ? { ...cls, checkInStatus } : cls)),
      })),
    }));
  }

  it('moves a refund onto the row when its class is pulled after loading', () => {
    const refundedLive = madeupRow('sun', 'Sunday Container Novice A', 'confirmed', 30, {
      amount: 30,
      on: '2026-12-01',
    });
    renderOrders(withCheckIn(toOrders([live(), refundedLive]), 'c-sun', 'pulled'));

    expect(rowFor('Sunday Container Novice A')).toHaveTextContent('Refunded $30.00 on Dec 1.');
    expect(screen.getAllByText(/refund/i)).toHaveLength(1);
  });

  it('moves a refund back under the dog when a loaded pull is cleared', () => {
    const pulled = madeupRow('sun', 'Sunday Container Novice A', 'confirmed', 30, {
      amount: 30,
      on: '2026-12-01',
    });
    pulled.classes = [{ ...pulled.classes[0], checkInStatus: 'pulled' }];
    renderOrders(withCheckIn(toOrders([live(), pulled]), 'c-sun', undefined));

    expect(rowFor('Sunday Container Novice A')).not.toHaveTextContent(/refund/i);
    // Back under the dog, read against both live classes' fees ($60).
    expect(
      screen.getByText('Partial refund of $30.00 issued Dec 1.', { selector: 'p' })
    ).toBeInTheDocument();
  });

  it('reads the footer refund against the live fees of every order, not only the refunded one', () => {
    const pulledRefunded = madeupRow('sun', 'Sunday Container Novice A', 'confirmed', 30, {
      amount: 30,
      on: '2026-12-01',
    });
    pulledRefunded.classes = [{ ...pulledRefunded.classes[0], checkInStatus: 'pulled' }];
    // Order A: the pulled, refunded class and its unrefunded $30 sibling.
    // Order B: a live $30 class refunded in full.
    const otherOrder = {
      ...madeupRow('tue', 'Tuesday Exterior Novice A', 'confirmed', 30, {
        amount: 30,
        on: '2026-12-01',
      }),
      registrationId: 'r-madeup-2',
    };
    renderRows([live(), pulledRefunded, otherOrder]);

    expect(rowFor('Sunday Container Novice A')).toHaveTextContent('Refunded $30.00 on Dec 1.');
    // $30 back against $60 of live fees across both orders.
    expect(
      screen.getByText('Partial refund of $30.00 issued Dec 1.', { selector: 'p' })
    ).toBeInTheDocument();
  });

  it('shows a recorded refund even when its date is missing', () => {
    const row = withdrawnRefunded();
    delete row.refundedAt;
    renderRows([live(), row]);

    expect(rowFor('Sunday Container Novice A')).toHaveTextContent(/Refunded \$30\.00\.(?! on)/);
  });

  it('acknowledges an undated refund without its amount on an unconfirmed read', () => {
    const row = withdrawnRefunded();
    delete row.refundedAt;
    renderRows([live(), row], 'replica-after-error');

    const text = rowFor('Sunday Container Novice A');
    expect(text).toHaveTextContent('A refund was issued.');
    expect(text).not.toHaveTextContent('$30.00');
  });

  it('withholds the amount when the read is unconfirmed, keeping the fact', () => {
    renderRows([live(), withdrawnRefunded()], 'replica-after-error');

    const row = rowFor('Sunday Container Novice A');
    expect(row).toHaveTextContent('A refund was issued Dec 1.');
    expect(row).not.toHaveTextContent('$30.00');
  });
});
