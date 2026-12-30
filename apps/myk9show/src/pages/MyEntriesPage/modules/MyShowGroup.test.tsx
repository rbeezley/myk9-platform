/**
 * Money and status variants of a My Shows show group (MYK9-482, task 2.5).
 *
 * Money is only allowed to speak when it needs something: exactly one strip
 * per show, no chips, and a paid confirmation that retires on Dismiss.
 */
import { chooseDoorOption, optionsButtonName } from './classDoor.testHelpers';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { EntryStatus, PaymentStatus } from '@/types/show-registration-types';
import { render } from '@/test/utils/testUtils';
import {
  day,
  makeClass,
  makeRow,
  NOW,
  onlineLedgerFor,
  openShowActions,
  toOrders,
} from '@/test/fixtures/myShowsFixtures';
import { parseShowDate } from './myEntriesStats.helpers';
import { balanceDueWhereToPay } from './needsAttention';
import { MyShowCards } from '@/test/fixtures/myShowCards';
import { MyShowsList, type MyShowsListProps } from './MyShowsList';
import type { MyEntry } from './my-entries-types';
import type { PaidStripPayment } from './paidStripSeen';
import { mapEntryStatus } from '@/services/entryDisplay/entryStatusUiAdapter';
import { getEntryStatusKindForDisplay } from '@/services/entryDisplay/entryDisplaySelectors';

// The paid strip reads the My Payments ledger (MYK9-1275). Each test sets the
// ledger the webhook would have written for its rows.
const ledger = vi.hoisted(() => ({ current: [] as PaidStripPayment[] }));
vi.mock('@/features/payments/useMyPayments', () => ({
  useMyPayments: () => ({ data: ledger.current }),
}));

function renderRows(rows: MyEntry[], overrides: Partial<MyShowsListProps> = {}, cards = false) {
  ledger.current = onlineLedgerFor(rows);
  const props: MyShowsListProps = {
    filteredEntries: toOrders(rows),
    source: 'confirmed',
    seenResultReleaseKeys: new Set<string>(),
    now: NOW,
    onCheckInDay: vi.fn(),
    onOpenCheckIn: vi.fn(),
    onOpenEdit: vi.fn(),
    onOpenReceipts: vi.fn(),
    onLeaveClass: vi.fn(),
    ...overrides,
  };
  return render(cards ? <MyShowCards {...props} /> : <MyShowsList {...props} />);
}

/** The full show card, as Today shows it; an upcoming show in the list is a row of dog lines. */
function renderCards(rows: MyEntry[], overrides: Partial<MyShowsListProps> = {}) {
  return renderRows(rows, overrides, true);
}

/** A show still ahead of `NOW`, so nothing is judged as past. */
function futureShowRow(overrides: Partial<MyEntry> = {}): MyEntry {
  return makeRow({
    showId: 'show-flint',
    showName: 'Flint Hills Fall Classic',
    showDate: day('2026-11-14'),
    showEndDate: day('2026-11-15'),
    ...overrides,
  });
}

beforeEach(() => {
  localStorage.clear();
});

const FLINT = 'Flint Hills Fall Classic';

/** The card's one Actions menu, opened (MYK9-631 AC2). */
async function flintMenu() {
  return openShowActions(userEvent.setup(), FLINT);
}

describe('balance due', () => {
  const rows = [
    futureShowRow({
      id: 'e-scout',
      dogId: 'dog-scout',
      dogName: 'Scout',
      totalFee: 45,
      paymentStatus: PaymentStatus.PENDING,
      paymentMethod: 'online',
      classes: [
        makeClass({
          id: 'c-scout-1',
          fee: 45,
          trialDate: day('2026-11-14'),
          paymentStatus: PaymentStatus.PENDING,
          paymentMethod: 'online',
        }),
      ],
    }),
  ];

  it('states one status line naming the dog and the amount, with no pay button', () => {
    renderRows(rows);

    const status = within(screen.getByTestId('show-balance-due'));
    expect(status.getByText('Waiting on payment')).toBeInTheDocument();
    expect(status.getByText('$45.00 in entry fees due')).toBeInTheDocument();
    expect(
      status.getByText(
        "Scout's entry is waiting on payment. Finish paying is under Needs your attention, near the top of this page."
      )
    ).toBeInTheDocument();

    // Owner decision 2026-12-20 (MYK9-3294): the one Finish paying button lives in Needs your
    // attention (NeedsAttentionSection.test.tsx); the card keeps the balance as text.
    expect(screen.queryByRole('link', { name: /Finish paying/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /pay/i })).not.toBeInTheDocument();
  });

  // INTENT (ShowStatusLine): a balance due is never hidden behind a disclosure. With two upcoming
  // shows, each is a closed row (MYK9-3433), and the unpaid one still states its balance.
  it('keeps the balance on a closed upcoming row', () => {
    renderRows([
      ...rows,
      makeRow({
        id: 'e-later',
        registrationId: 'r-later',
        showId: 'show-later',
        showName: 'Later Paid Trial',
        showDate: day('2026-12-05'),
        showEndDate: day('2026-12-06'),
        dogId: 'dog-nova',
        dogName: 'Nova',
        classes: [makeClass({ id: 'c-later', trialDate: day('2026-12-05') })],
      }),
    ]);

    const flint = screen.getByRole('region', { name: FLINT });
    expect(within(flint).getByRole('button', { name: FLINT })).toHaveAttribute(
      'aria-expanded',
      'false'
    );
    const status = within(within(flint).getByTestId('show-balance-due'));
    expect(status.getByText('Waiting on payment')).toBeInTheDocument();
    expect(status.getByText('$45.00 in entry fees due')).toBeInTheDocument();
  });

  it('drops the money word from the meta line while a balance is owed', () => {
    renderRows(rows);

    expect(screen.queryByText('Paid')).not.toBeInTheDocument();
    expect(screen.queryByText(/at show$/)).not.toBeInTheDocument();
  });

  // Codex, PR 5549: Needs your attention quotes the balance from every order of the show, so the
  // card must quote the same figure when a filter shows only one of the show's unpaid orders.
  it('quotes the whole show balance when a filter shows only one unpaid order', () => {
    const second = futureShowRow({
      id: 'e-maple',
      dogId: 'dog-maple',
      dogName: 'Maple',
      totalFee: 45,
      paymentStatus: PaymentStatus.PENDING,
      paymentMethod: 'online',
      classes: [
        makeClass({
          id: 'c-maple-1',
          fee: 45,
          trialDate: day('2026-11-14'),
          paymentStatus: PaymentStatus.PENDING,
          paymentMethod: 'online',
        }),
      ],
    });
    renderRows(rows, { allOrders: toOrders([...rows, second]) });

    expect(screen.getByTestId('show-balance-due')).toHaveTextContent('$90.00 in entry fees due');
    expect(screen.queryByText(/\$45\.00 in entry fees due/)).not.toBeInTheDocument();
  });
});

describe('balanceDueWhereToPay', () => {
  it('points at Finish paying only when the attention item has a cart link', () => {
    expect(balanceDueWhereToPay('/cart?showId=s', 's')).toBe(
      'Finish paying is under Needs your attention, near the top of this page.'
    );
  });

  it('names the same fallback the attention item shows when there is no cart link', () => {
    expect(balanceDueWhereToPay(null, 's')).toBe('Contact the show secretary to pay.');
    expect(balanceDueWhereToPay(null, '')).toBe('Payment options are still loading.');
  });
});

describe('pay at show', () => {
  it('says so in the meta line and renders no strip', () => {
    renderRows([
      futureShowRow({
        id: 'e-check',
        dogId: 'dog-scout',
        dogName: 'Scout',
        paymentStatus: PaymentStatus.PENDING,
        paymentMethod: 'check',
        classes: [
          makeClass({
            id: 'c-check-1',
            trialDate: day('2026-11-14'),
            paymentStatus: PaymentStatus.PENDING,
            paymentMethod: 'check',
          }),
        ],
      }),
    ]);

    // MYK9-3798: the amount still to bring is named.
    expect(screen.getByText(/^Pay \$\d+\.00 at show$/)).toBeInTheDocument();
    expect(screen.queryByText(/waiting on payment/)).not.toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: /^(Pay \$|Finish paying$)/ })
    ).not.toBeInTheDocument();
  });
});

describe('pending review', () => {
  it('reassures the exhibitor beneath the class rows', () => {
    renderCards([
      futureShowRow({
        id: 'e-pending',
        dogId: 'dog-willow',
        dogName: 'Willow',
        entryStatus: EntryStatus.PENDING,
        classes: [
          makeClass({
            id: 'c-pending-1',
            trialDate: day('2026-11-14'),
            entryStatus: EntryStatus.PENDING,
          }),
        ],
      }),
    ]);

    expect(screen.getByText('The show secretary is reviewing this entry.')).toBeInTheDocument();
    expect(screen.getByText('Pending review')).toBeInTheDocument();
  });

  // MYK9-3294: "Paid" never stands in for "accepted"; the status line counts both.
  it('says Paid and how many classes are accepted or pending review, apart', () => {
    renderRows([
      futureShowRow({
        id: 'e-mixed',
        dogId: 'dog-willow',
        dogName: 'Willow',
        classes: [
          makeClass({ id: 'c-acc', trialDate: day('2026-11-14') }),
          makeClass({
            id: 'c-pend',
            trialDate: day('2026-11-14'),
            entryStatus: EntryStatus.PENDING,
          }),
        ],
      }),
    ]);

    const status = within(screen.getByTestId('show-status'));
    expect(status.getByText('Paid')).toBeInTheDocument();
    expect(status.getByText('1 accepted')).toBeInTheDocument();
    expect(status.getByText('1 pending review')).toBeInTheDocument();
  });
});

describe('unassigned armband', () => {
  it('says the armband is not assigned yet rather than showing a bare dash', () => {
    renderCards([
      futureShowRow({
        id: 'e-noband',
        dogId: 'dog-willow',
        dogName: 'Willow',
        armband: undefined,
        classes: [makeClass({ id: 'c-noband-1', trialDate: day('2026-11-14') })],
      }),
    ]);

    const region = screen.getByRole('region', { name: 'Flint Hills Fall Classic' });
    const note = within(region).getByText('Armband not assigned yet');
    expect(note).toHaveClass('text-muted-foreground');
    expect(within(region).queryByText('—')).not.toBeInTheDocument();
  });
});

describe('paid confirmation', () => {
  function paidRow(
    classCount: number,
    entryStatus: EntryStatus,
    overrides: Partial<MyEntry> = {}
  ): MyEntry {
    return futureShowRow({
      id: 'e-paid',
      dogId: 'dog-willow',
      dogName: 'Willow',
      totalFee: 45 * classCount,
      entryStatus,
      paymentStatus: PaymentStatus.PAID_ONLINE,
      paymentMethod: 'online',
      // Paid (submitted) two days before NOW, inside the 14-day confirmation
      // window. `lastUpdated` is deliberately OLDER: the window keys on the
      // checkout moment, and a later unrelated write must not matter.
      submittedAt: new Date('2026-10-22T12:00:00Z'),
      lastUpdated: new Date('2026-09-02T00:00:00Z'),
      classes: Array.from({ length: classCount }, (_, i) =>
        makeClass({
          id: `c-paid-${i + 1}`,
          fee: 45,
          trialDate: day('2026-11-14'),
          entryStatus,
          paymentStatus: PaymentStatus.PAID_ONLINE,
          paymentMethod: 'online',
        })
      ),
      ...overrides,
    });
  }
  const paidRows = [paidRow(1, EntryStatus.PENDING)];

  it('shows one green strip with the amount and date, and says the secretary is next', () => {
    renderRows(paidRows);

    expect(
      screen.getByText(/^Paid \$45\.00 on [A-Z][a-z]{2} \d{1,2}, \d{4}\.$/)
    ).toBeInTheDocument();
    expect(
      screen.getByText(/^The secretary will review it next\. Receipt sent to your email\./)
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'See My Payments' })).toHaveAttribute(
      'href',
      '/exhibitor/payments'
    );
  });

  // MYK9-1275: the strip echoes the My Payments row. A dog name or class count
  // paired with the gross charge was false after a refund or a partly
  // fulfilled checkout, so neither is said.
  it('names no dog and no class count, only the charge', () => {
    renderRows([paidRow(7, EntryStatus.PENDING)]);

    const head = screen.getByText(/^Paid \$315\.00 on /);
    expect(head).not.toHaveTextContent(/Willow|class/);
  });

  it('drops "will review it next" once every covered entry is accepted', () => {
    renderRows([paidRow(7, EntryStatus.ACCEPTED)]);

    expect(screen.getByText(/^Paid \$315\.00 on /)).toBeInTheDocument();
    expect(screen.getByText(/^Receipt sent to your email\./)).toBeInTheDocument();
    expect(screen.queryByText(/will review it next/)).not.toBeInTheDocument();
  });

  it('keeps "will review it next" while any covered entry is still pending', () => {
    const row = paidRow(2, EntryStatus.ACCEPTED);
    row.classes = [
      row.classes[0],
      makeClass({
        id: 'c-paid-2',
        fee: 45,
        trialDate: day('2026-11-14'),
        entryStatus: EntryStatus.PENDING,
        paymentStatus: PaymentStatus.PAID_ONLINE,
        paymentMethod: 'online',
      }),
    ];
    renderRows([row]);

    expect(screen.getByText(/will review it next/)).toBeInTheDocument();
  });

  // Driven through the REAL raw `entries.entry_status`, classified by the same
  // two mappers `useMyEntriesData` applies: a freshly paid online entry is
  // stored as 'paid', which the display kind calls accepted but the app's rule
  // keeps awaiting the secretary (payment is not acceptance).
  it.each([
    ['paid', true],
    ['promotion-expired', false],
    ['pending', true],
    ['waitlist', true],
    ['move-up-requested', true],
    ['confirmed', false],
    ['accepted', false],
    ['checked-in', false],
    ['completed', false],
    ['withdrawn', false],
  ])('raw entry_status %s: awaiting the secretary is %s', (raw, awaiting) => {
    renderRows([
      futureShowRow({
        id: 'e-raw',
        dogId: 'dog-willow',
        dogName: 'Willow',
        paymentStatus: PaymentStatus.PAID_ONLINE,
        paymentMethod: 'online',
        submittedAt: new Date('2026-10-22T12:00:00Z'),
        classes: [
          makeClass({
            id: 'c-raw-1',
            fee: 45,
            trialDate: day('2026-11-14'),
            entryStatus: mapEntryStatus(raw),
            entryStatusKind: getEntryStatusKindForDisplay(raw, null),
            paymentStatus: PaymentStatus.PAID_ONLINE,
            rawPaymentStatus: PaymentStatus.PAID_ONLINE,
            paymentMethod: 'online',
          }),
        ],
      }),
    ]);

    const review = screen.queryByText(/will review it next/);
    if (awaiting) expect(review).toBeInTheDocument();
    else expect(review).not.toBeInTheDocument();
  });

  it('retires on Dismiss and stays retired on the next render', async () => {
    const user = userEvent.setup();
    const { unmount } = renderRows(paidRows);

    await user.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByText(/^Paid \$45\.00 on /)).not.toBeInTheDocument();

    unmount();
    renderRows(paidRows);
    expect(screen.queryByText(/^Paid \$45\.00 on /)).not.toBeInTheDocument();
  });
});

describe('entries-close deadline', () => {
  /** An editable (accepted, still-open) order, so the header may state a deadline. */
  function editableRow(entryCloseDate: Date | undefined): MyEntry {
    return futureShowRow({
      id: 'e-close',
      dogId: 'dog-scout',
      dogName: 'Scout',
      entryStatus: EntryStatus.ACCEPTED,
      entryCloseDate,
      classes: [makeClass({ id: 'c-close-1', trialDate: day('2026-11-14') })],
    });
  }

  it('states the deadline once, as the change window, while editing is still possible', async () => {
    renderRows([editableRow(day('2026-11-01'))]);

    expect(screen.getByText('Change entries through Nov 1, 2026')).toBeInTheDocument();
    const menu = await flintMenu();
    expect(
      menu.getByRole('menuitem', { name: 'Change handler or jump height' })
    ).toBeInTheDocument();
  });

  it('drops the deadline — and the edit control — once the close date has passed', async () => {
    renderRows([editableRow(day('2026-01-01'))]);

    // What must be gone is the stated DATE ("Entries closed" is the post-deadline state
    // MYK9-502 added).
    expect(screen.queryByText(/Change entries through/)).not.toBeInTheDocument();
    const menu = await flintMenu();
    expect(
      menu.queryByRole('menuitem', { name: 'Change handler or jump height' })
    ).not.toBeInTheDocument();
  });

  it('says nothing about a deadline the show never set', () => {
    renderRows([editableRow(undefined)]);

    expect(screen.queryByText(/Change entries through/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Entries close/)).not.toBeInTheDocument();
  });

  // MYK9-384 (E28): the DATE column reaches the page through `parseShowDate`.
  // Rendering it through `new Date()` dated a Jan 2 deadline to Jan 1 west of
  // UTC, so My Shows disagreed with the show detail page and with the server
  // guard, which keeps the show open through the END of Jan 2.
  describe('renders the deadline on its written calendar day', () => {
    const originalTimezone = process.env.TZ;

    afterEach(() => {
      if (originalTimezone === undefined) delete process.env.TZ;
      else process.env.TZ = originalTimezone;
    });

    it.each(['America/Chicago', 'UTC', 'Asia/Tokyo', 'Pacific/Kiritimati'])(
      'shows "Jan 2, 2027" for entry_close_date 2027-01-02T00:00:00+00:00 in %s',
      timezone => {
        process.env.TZ = timezone;

        // Exactly what useMyEntriesData builds from the DB column.
        renderRows([editableRow(parseShowDate('2027-01-02T00:00:00+00:00'))]);

        expect(screen.getByText('Change entries through Jan 2, 2027')).toBeInTheDocument();
      }
    );
  });
});

describe('post-deadline help (MYK9-502)', () => {
  /** An order past its close date whose status is still editable. */
  function closedRow(overrides: Partial<MyEntry> = {}): MyEntry {
    return futureShowRow({
      id: 'e-closed',
      dogId: 'dog-scout',
      dogName: 'Scout',
      entryStatus: EntryStatus.ACCEPTED,
      entryCloseDate: day('2026-01-01'),
      classes: [makeClass({ id: 'c-closed-1', trialDate: day('2026-11-14') })],
      ...overrides,
    });
  }

  it('offers the show team once nothing is editable any more', async () => {
    renderRows([closedRow()]);

    expect(screen.getByText('Entries closed')).toBeInTheDocument();
    const menu = await flintMenu();
    const link = menu.getByRole('menuitem', {
      name: 'Message the show secretary about Flint Hills Fall Classic',
    });
    expect(link).toHaveAttribute('href', '/messages/show-flint');
    expect(
      menu.queryByRole('menuitem', { name: 'Change handler or jump height' })
    ).not.toBeInTheDocument();
  });

  // Codex, PR #2201: the close date is inclusive. NOW is midday Central on
  // 24 Oct 2026, so a show closing THAT day is still open — reading the
  // instant instead of the calendar day retired the controls a day early.
  it('offers the edit item through the whole close date', async () => {
    renderRows([closedRow({ entryCloseDate: day('2026-10-24') })]);

    // Codex P1: the exhibitor must never be left with neither control.
    const menu = await flintMenu();
    expect(
      menu.getByRole('menuitem', { name: 'Change handler or jump height' })
    ).toBeInTheDocument();
    expect(screen.queryByText('Entries closed')).not.toBeInTheDocument();
  });

  // MYK9-631: "Message the show secretary" used to appear ONLY after entries
  // closed, so an exhibitor with a question before the deadline had nowhere to
  // ask it. It is now offered on every card that knows its show.
  it('offers the show team BEFORE the deadline too', async () => {
    renderRows([closedRow({ entryCloseDate: day('2026-10-24') })]);

    const menu = await flintMenu();
    expect(menu.getByRole('menuitem', { name: /Message the show secretary/ })).toHaveAttribute(
      'href',
      '/messages/show-flint'
    );
  });

  it('speaks the day AFTER the close date', () => {
    renderRows([closedRow({ entryCloseDate: day('2026-10-23') })]);

    expect(screen.getByText('Entries closed')).toBeInTheDocument();
  });

  it('stays silent while any order can still be edited', async () => {
    renderRows([
      closedRow(),
      futureShowRow({
        id: 'e-open',
        registrationId: 'r2',
        dogId: 'dog-willow',
        dogName: 'Willow',
        entryStatus: EntryStatus.ACCEPTED,
        entryCloseDate: day('2026-11-01'),
        classes: [makeClass({ id: 'c-open-1', trialDate: day('2026-11-14') })],
      }),
    ]);

    const menu = await flintMenu();
    expect(
      menu.getByRole('menuitem', { name: 'Change handler or jump height' })
    ).toBeInTheDocument();
    expect(screen.queryByText('Entries closed')).not.toBeInTheDocument();
  });

  it('says nothing once the show itself is over', () => {
    renderRows([
      closedRow({
        showDate: day('2026-08-01'),
        showEndDate: day('2026-08-02'),
        entryCloseDate: day('2026-07-01'),
        classes: [makeClass({ id: 'c-closed-1', trialDate: day('2026-08-02') })],
      }),
    ]);

    expect(screen.queryByText('Entries closed')).not.toBeInTheDocument();
  });

  it('withholds the link while the show relation is still replicating', async () => {
    renderRows([closedRow({ showId: '' })]);

    const menu = await flintMenu();
    expect(
      menu.queryByRole('menuitem', { name: /Message the show secretary/ })
    ).not.toBeInTheDocument();
  });
});

describe('venue directions', () => {
  it('links the place label at a Google Maps route built from venue, city and state', () => {
    renderRows([
      futureShowRow({
        id: 'e-venue',
        dogId: 'dog-scout',
        dogName: 'Scout',
        location: { venue: 'Test Venue', city: 'Portland', state: 'OR' },
        classes: [makeClass({ id: 'c-venue-1', trialDate: day('2026-11-14') })],
      }),
    ]);

    const link = screen.getByRole('link', { name: 'Get directions to Test Venue, Portland, OR' });
    // An upcoming show is a row (MYK9-3433): its head names the place, so the opened row's link
    // reads Directions.
    expect(link).toHaveAttribute(
      'href',
      'https://www.google.com/maps/dir/?api=1&destination=Test%20Venue%2C%20Portland%2C%20OR'
    );
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(link).toHaveTextContent('Directions');
    expect(screen.getByText(/Portland, OR/)).toBeInTheDocument();
  });

  it('falls back to plain text when no address part is known', () => {
    renderRows([
      futureShowRow({
        id: 'e-novenue',
        dogId: 'dog-scout',
        dogName: 'Scout',
        location: { venue: '', city: '', state: '' },
        classes: [makeClass({ id: 'c-novenue-1', trialDate: day('2026-11-14') })],
      }),
    ]);

    expect(screen.queryByRole('link', { name: /Get directions/ })).not.toBeInTheDocument();
  });
});

describe('add to calendar', () => {
  function calendarRow(showId: string): MyEntry {
    return futureShowRow({
      id: 'e-cal',
      showId,
      dogId: 'dog-scout',
      dogName: 'Scout',
      classes: [makeClass({ id: 'c-cal-1', trialDate: day('2026-11-14') })],
    });
  }

  it('offers the control once the show id is known', async () => {
    renderRows([calendarRow('show-flint')]);

    const menu = await flintMenu();
    expect(menu.getByRole('menuitem', { name: 'Add to calendar' })).toBeInTheDocument();
  });

  it('withholds it while the show relation is still replicating', async () => {
    // The guard travels WITH the control: AddToCalendarDialog issues a
    // subscription for the id the moment it opens, so an empty showId must not
    // be reachable at all.
    renderRows([calendarRow('')]);

    const menu = await flintMenu();
    expect(menu.queryByRole('menuitem', { name: 'Add to calendar' })).not.toBeInTheDocument();
  });
});

describe('unresolved show id (Codex, PR #2198)', () => {
  // The positive control for the absence assertions below: the same fixture
  // WITH a show id offers all three, so a renamed item cannot turn this into a
  // test that passes on an empty menu.
  it('offers every show-bound item once the show id is known', async () => {
    renderRows([futureShowRow({ id: 'e-resolved' })]);

    const menu = await flintMenu();
    expect(menu.getByRole('menuitem', { name: /View the show page/ })).toBeInTheDocument();
    expect(menu.getByRole('menuitem', { name: 'Add to calendar' })).toBeInTheDocument();
    expect(menu.getByRole('menuitem', { name: /Add entry/ })).toBeInTheDocument();
  });

  it('offers no show-bound item while the show relation is still replicating', async () => {
    renderRows([futureShowRow({ id: 'e-unresolved', showId: '' })]);

    const menu = await flintMenu();
    expect(menu.queryByRole('menuitem', { name: /View the show page/ })).not.toBeInTheDocument();
    expect(menu.queryByRole('menuitem', { name: 'Add to calendar' })).not.toBeInTheDocument();
    expect(menu.queryByRole('menuitem', { name: /Add entry/ })).not.toBeInTheDocument();
    // Receipts needs only an order, so it survives the replication window —
    // withholding a receipt for a payment already taken is the one thing that
    // makes a real payment look lost.
    expect(menu.getByRole('menuitem', { name: 'Receipts' })).toBeInTheDocument();
  });
});

describe('what she paid, handed to the Pull or withdraw dialog (MYK9-2001)', () => {
  async function leaveTarget(
    paymentStatus: PaymentStatus,
    paymentMethod: string,
    raw?: PaymentStatus
  ) {
    const onLeaveClass = vi.fn();
    renderCards(
      [
        futureShowRow({
          id: 'e-scout',
          dogId: 'dog-scout',
          dogName: 'Scout',
          classes: [
            makeClass({
              id: 'c-scout-1',
              fee: 30,
              trialDate: day('2026-11-14'),
              paymentStatus,
              ...(raw ? { rawPaymentStatus: raw } : {}),
              paymentMethod,
            }),
          ],
        }),
      ],
      { onLeaveClass }
    );
    await chooseDoorOption(
      userEvent.setup(),
      screen.getByRole('button', { name: optionsButtonName('Scout') }),
      /^Pull or withdraw Scout/
    );
    return onLeaveClass.mock.calls[0]?.[0];
  }

  it('reads the reconciled status: a reopened desk payment has paid nothing', async () => {
    const target = await leaveTarget(PaymentStatus.PENDING, 'online', PaymentStatus.PAID_ONLINE);
    expect(target).toEqual(expect.objectContaining({ entryFee: 30, paidAs: null }));
  });

  it('reads the recorded method: a generic paid on a check is a check, not a card', async () => {
    const target = await leaveTarget(PaymentStatus.PAID_ONLINE, 'check');
    expect(target).toEqual(expect.objectContaining({ entryFee: 30, paidAs: 'check' }));
  });

  it('a card payment reads as online', async () => {
    const target = await leaveTarget(PaymentStatus.PAID_ONLINE, 'online');
    expect(target).toEqual(expect.objectContaining({ paidAs: 'online' }));
  });
});
