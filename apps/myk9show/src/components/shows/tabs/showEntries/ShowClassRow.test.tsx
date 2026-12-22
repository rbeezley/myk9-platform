import { describe, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { EntryStatus, PaymentStatus } from '@/types/show-registration-types';
import { groupEntriesByOrder } from '@/pages/MyEntriesPage/modules/groupEntriesByOrder';
import {
  groupEntriesByShow,
  indexOrdersById,
} from '@/pages/MyEntriesPage/modules/groupEntriesByShow';
import type { EntryClass, MyEntry } from '@/pages/MyEntriesPage/modules/my-entries-types';
import { withFixtureKind } from '@/test/fixtures/entryClassKind';
import { ShowClassRow, type ShowClassRowProps } from './ShowClassRow';

const SATURDAY = new Date('2030-10-26T00:00:00');

/** One accepted entry, grouped exactly as the page groups it. */
function fixture() {
  const cls: EntryClass = withFixtureKind({
    id: 'c1',
    entryStatus: EntryStatus.ACCEPTED,
    classId: 'class-1',
    name: 'Container Search',
    number: '101',
    fee: 25,
    status: 'entered',
    trialDate: SATURDAY,
    trialNumber: '1',
    trialTimezone: 'America/Chicago',
    paymentStatus: PaymentStatus.PAID_ONLINE,
    paymentMethod: 'online',
  });
  const entry: MyEntry = {
    id: 'e1',
    registrationId: 'r1',
    showId: 'show-1',
    showName: 'Heartland Classic',
    showDate: SATURDAY,
    showEndDate: SATURDAY,
    location: { venue: 'Expo Hall', city: 'Tulsa', state: 'OK' },
    dogName: 'Maggie',
    dogId: 'd1',
    armband: '10',
    classes: [cls],
    dogs: [],
    totalFee: 25,
    entryStatus: EntryStatus.ACCEPTED,
    paymentStatus: PaymentStatus.PAID_ONLINE,
    submittedAt: new Date('2030-09-01'),
    lastUpdated: new Date('2030-09-02'),
  };
  const [group] = groupEntriesByShow(groupEntriesByOrder([entry], new Date('2030-10-01')));
  const row = group.dogs[0]!.classes[0]!;
  return { cls: row, order: indexOrdersById(group)[row.orderId]! };
}

function renderRow(overrides: Partial<ShowClassRowProps> = {}) {
  const { cls, order } = fixture();
  const props: ShowClassRowProps = {
    cls,
    order,
    dogName: 'Maggie',
    dogClassIds: new Set(),
    onPaper: false,
    waitlistNothingDue: false,
    showId: 'show-1',
    checkInContext: {
      now: new Date('2030-10-01T12:00:00Z'),
      isPastShow: false,
      ordersById: { [order.id]: order },
    },
    showTrialNumber: false,
    seenResultReleaseKeys: new Set(),
    editableOrderIds: new Set([order.id]),
    onCheckInClass: vi.fn(),
    onOpenCheckIn: vi.fn(),
    onEditEntry: vi.fn(),
    onOpenReceipt: vi.fn(),
    onLeaveClass: vi.fn(),
    onClassChanged: vi.fn(),
    onResultRevealClick: vi.fn(),
    ...overrides,
  };
  render(
    <ul>
      <ShowClassRow {...props} />
    </ul>
  );
  return props;
}

describe('ShowClassRow', () => {
  it('opens a sheet with the same actions My Shows offers, and the receipt', async () => {
    const user = userEvent.setup();
    const props = renderRow();

    await user.click(screen.getByRole('button', { name: /open actions/i }));
    expect(screen.getByRole('button', { name: /change or leave this class/i })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Payment and receipt' }));
    expect(props.onOpenReceipt).toHaveBeenCalledWith(props.order);
  });

  it('routes leaving a class through the same door as My Shows', async () => {
    const user = userEvent.setup();
    const props = renderRow();

    await user.click(screen.getByRole('button', { name: /open actions/i }));
    await user.click(screen.getByRole('button', { name: /change or leave this class/i }));
    await user.click(await screen.findByRole('button', { name: /^Pull or withdraw Maggie/ }));

    expect(props.onLeaveClass).toHaveBeenCalledWith(props.cls, expect.any(String));
  });

  it('says when a class was moved from another', () => {
    renderRow({ movedUpFrom: 'Container Novice' });
    expect(screen.getByText('Class changed from Container Novice')).toBeInTheDocument();
  });
});
