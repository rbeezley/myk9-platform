import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@/test/utils/testUtils';
import { EntriesPanel } from './EntriesPanel';
import {
  groupCartByDogAndDay,
  type PanelClass,
  type PanelDog,
  type PanelTrial,
} from './EntriesPanel.helpers';
import { calculateTotalFees } from '../PaymentStep/utils';
import { calculatePlatformFeeCents, type PlatformFeeRates } from '@/store/cartStore.helpers';
import type { CartItemWithDetails } from '@/store/cartStore';
import type { PaymentMethod } from '@/types/show-registration-types';

const state = vi.hoisted(() => ({
  rates: { percent: 7, flatCents: 0, minCents: 0 } as PlatformFeeRates,
}));

vi.mock('@/hooks/queries/usePlatformFeeRates', () => ({
  usePlatformFeeRates: () => state.rates,
}));

const dogs = new Map<string, PanelDog>([
  ['dog-1', { id: 'dog-1', name: 'Ridgeside Rover', callName: 'Rover' }],
  ['dog-2', { id: 'dog-2', name: 'Ridgeside Juno', callName: 'Juno' }],
]);
const trials = new Map<string, PanelTrial>([
  ['trial-1', { id: 'trial-1', name: 'Trial 1', trialDate: '2026-08-01' }],
]);

function panelClasses(count: number): Map<string, PanelClass> {
  return new Map(
    Array.from({ length: count }, (_, index) => [
      `class-${index}`,
      {
        id: `class-${index}`,
        trialId: 'trial-1',
        element: 'Container',
        level: `Level ${index}`,
        className: `Class ${index}`,
      },
    ])
  );
}

function cartItems(count: number, dogId = 'dog-1'): CartItemWithDetails[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `item-${index}`,
    cart_id: 'cart-1',
    dog_id: dogId,
    class_id: `class-${index}`,
    handler_id: null,
    handler_name: null,
    entry_fee_cents: 3000,
    jump_height: null,
    special_requests: null,
    junior_fee_declared: false,
    created_at: '2026-06-28T00:00:00.000Z',
  }));
}

/** The SAME fee calculation the payment step feeds its summary. */
function fees(classCount = 1, waitlist = false) {
  const classes = Array.from({ length: classCount }, (_, index) => ({
    id: `class-${index}`,
    className: `Class ${index}`,
    entryFee: 30,
  }));
  return calculateTotalFees(
    ['dog-1'],
    [
      {
        dogId: 'dog-1',
        trialId: 'trial-1',
        selectedClasses: classes.map(c => ({ classId: c.id })),
      },
    ],
    [{ id: 'dog-1', name: 'Rover' }],
    classes,
    undefined,
    new Set(waitlist ? classes.map(c => c.id) : [])
  );
}

function groupsFor(classCount: number, dogIds = ['dog-1']) {
  return groupCartByDogAndDay(
    dogIds.flatMap(dogId => cartItems(classCount, dogId)),
    dogs,
    panelClasses(classCount),
    trials,
    dogIds
  );
}

describe('EntriesPanel wording (MYK9-1278)', () => {
  it('calls the side panel "Your entry", never a cart', () => {
    renderPanel();
    expect(screen.getAllByRole('heading', { name: 'Your entry' }).length).toBeGreaterThan(0);
    expect(screen.queryByText(/cart/i)).not.toBeInTheDocument();
  });
});

function renderPanel(props: Partial<React.ComponentProps<typeof EntriesPanel>> = {}) {
  return render(<EntriesPanel groups={groupsFor(1)} {...props} />);
}

function paymentPanel(props: Partial<React.ComponentProps<typeof EntriesPanel>> = {}) {
  return (
    <EntriesPanel
      groups={groupsFor(1)}
      variant="payment"
      paymentMethod="credit_card"
      feeCalculation={fees()}
      {...props}
    />
  );
}

/** The panel's own desktop aside — the phone bar renders the same numbers. */
function aside() {
  return within(screen.getByTestId('entries-panel'));
}

beforeEach(() => {
  state.rates = { percent: 7, flatCents: 0, minCents: 0 };
});

/**
 * These figures were the RETIRED `PaymentSummaryCard`'s. The assertions were
 * written and run against BOTH renderings before the card was deleted — the
 * card's own quotes ($32.10 at 7% on a $30 entry, $99.30 with a flat 30¢ over
 * three classes, the $2.50 floor) are reproduced here verbatim, and the
 * expected value is independently recomputed from `calculatePlatformFeeCents`
 * so the pin is arithmetic, not a screenshot of the old component.
 */
describe('EntriesPanel payment total agrees with the retired PaymentSummaryCard', () => {
  it.each([
    { rates: { percent: 7, flatCents: 0, minCents: 0 }, classCount: 1 },
    { rates: { percent: 10, flatCents: 30, minCents: 100 }, classCount: 3 },
    { rates: { percent: 1, flatCents: 30, minCents: 250 }, classCount: 1 },
    { rates: { percent: 14.5, flatCents: 0, minCents: 0 }, classCount: 2 },
  ])('quotes the same amount due as the card for %j', ({ rates, classCount }) => {
    state.rates = rates;
    const feeCalculation = fees(classCount);
    const entryFeeCents = Math.round(feeCalculation.total * 100);
    const expected = entryFeeCents + calculatePlatformFeeCents(entryFeeCents, rates);
    const expectedText = `$${(expected / 100).toFixed(2)}`;

    render(paymentPanel({ groups: groupsFor(classCount), feeCalculation }));
    expect(aside().getByText('Total due')).toBeInTheDocument();
    expect(aside().getAllByText(expectedText).length).toBeGreaterThan(0);
  });

  it.each(['check', 'cash', 'secretary_paid', 'group_payment', ''] as const)(
    'drops the service fee when the method is %s',
    paymentMethod => {
      render(paymentPanel({ paymentMethod: paymentMethod as PaymentMethod | '' }));
      expect(aside().getAllByText('$30.00').length).toBeGreaterThan(0);
      expect(aside().queryByText(/myK9Show fee|Card processing/)).not.toBeInTheDocument();
    }
  );

  it('keeps a free entry (the waived method) at zero', () => {
    render(paymentPanel({ paymentMethod: 'waived' }));
    expect(aside().getByText('$0.00 (Free entry)')).toBeInTheDocument();
    expect(aside().queryByText(/myK9Show fee|Card processing/)).not.toBeInTheDocument();
  });

  it('does not charge wait-list-only entries even with a fee floor', () => {
    state.rates = { percent: 7, flatCents: 30, minCents: 250 };
    render(paymentPanel({ groups: groupsFor(2), feeCalculation: fees(2, true) }));
    expect(aside().getAllByText('$0.00').length).toBeGreaterThan(0);
    expect(aside().queryByText(/myK9Show fee|Card processing/)).not.toBeInTheDocument();
  });

  it('withholds the fee and total while availability is unresolved', () => {
    render(paymentPanel({ capacityReady: false }));
    expect(aside().getAllByText('Checking availability').length).toBeGreaterThan(0);
    expect(aside().queryByText(/myK9Show fee|Card processing/)).not.toBeInTheDocument();
    expect(aside().queryByText('$32.10')).not.toBeInTheDocument();
  });

  it('explains why Next is blocked when payment is due but no method is chosen', () => {
    render(paymentPanel({ paymentMethod: '' }));
    expect(aside().getByText('Not selected')).toBeInTheDocument();
    expect(aside().getByText(/Choose a payment method to continue/i)).toBeInTheDocument();
  });

  it('drops the missing-method hint once a method is chosen', () => {
    render(paymentPanel({ paymentMethod: 'check' }));
    expect(aside().getByText('Check (pay at show)')).toBeInTheDocument();
    expect(aside().queryByText(/Choose a payment method to continue/i)).not.toBeInTheDocument();
  });

  it('names no method and asks for no at-show payment on a waitlist-only entry (MYK9-2673)', () => {
    render(paymentPanel({ paymentMethod: 'check', waitlistOnly: true }));
    expect(aside().queryByText('Payment method')).not.toBeInTheDocument();
    expect(aside().queryByText('Check (pay at show)')).not.toBeInTheDocument();
    expect(aside().queryByText(/Payment must be completed at the show/i)).not.toBeInTheDocument();
  });
});

describe('EntriesPanel before payment', () => {
  it('itemises each dog by trial day and level with an entry-fee total', () => {
    renderPanel({ groups: groupsFor(2) });
    const panel = aside();
    expect(panel.getByText('Rover')).toBeInTheDocument();
    expect(panel.getByText('Container Level 0')).toBeInTheDocument();
    expect(panel.getAllByText('Sat ·').length).toBe(2);
    expect(panel.getByText('2 classes')).toBeInTheDocument();
    expect(panel.getByText('Entry fees')).toBeInTheDocument();
    expect(panel.getByText('$60.00')).toBeInTheDocument();
  });

  it('says where the service fee appears and never totals one before payment', () => {
    renderPanel();
    expect(aside().getByText('Plus a service fee, shown at payment.')).toBeInTheDocument();
    // MYK9-1963: nothing before the Payment step explains how to avoid the fee.
    expect(aside().queryByText(/only when paying by card/i)).not.toBeInTheDocument();
    expect(aside().queryByText('Total due')).not.toBeInTheDocument();
  });

  it('promises no service fee to a secretary keying in an entry, who cannot pay by card (MYK9-2020)', () => {
    renderPanel({ staffWorkflow: true });
    expect(aside().queryByText(/service fee/i)).not.toBeInTheDocument();
    expect(aside().getByText('Entry fees')).toBeInTheDocument();
  });

  it('lists a selected dog with no classes and a $0.00 total', () => {
    renderPanel({
      groups: groupCartByDogAndDay([], dogs, panelClasses(1), trials, ['dog-1', 'dog-2']),
    });
    expect(aside().getAllByText('No classes yet')).toHaveLength(2);
    expect(aside().getByText('0 classes')).toBeInTheDocument();
    expect(aside().getByText('$0.00')).toBeInTheDocument();
    // MYK9-2673: nothing is charged on $0, so no service fee is promised.
    expect(aside().queryByText(/service fee/i)).not.toBeInTheDocument();
  });

  it('shows the total once per rendering, not twice', () => {
    renderPanel();
    expect(aside().getAllByText('Entry fees')).toHaveLength(1);
  });
});

describe('EntriesPanel phone bar', () => {
  it('reads "N classes · $X" and carries the wizard navigation', () => {
    render(<EntriesPanel groups={groupsFor(5)} navigation={<button type="button">Next</button>} />);
    const bar = within(screen.getByTestId('entries-panel-bar'));
    expect(bar.getByTestId('entries-panel-total')).toHaveTextContent(
      '5 classes · $150.00 entry fees'
    );
    expect(bar.getByRole('button', { name: 'Next' })).toBeInTheDocument();
  });

  it('expands the itemised list from the Details control', async () => {
    const { user } = render(<EntriesPanel groups={groupsFor(2)} />);
    const bar = within(screen.getByTestId('entries-panel-bar'));
    expect(screen.queryByTestId('entries-panel-details-list')).not.toBeInTheDocument();

    const details = bar.getByTestId('entries-panel-details');
    expect(details).toHaveAttribute('aria-expanded', 'false');
    await user.click(details);

    expect(details).toHaveAttribute('aria-expanded', 'true');
    const list = within(screen.getByTestId('entries-panel-details-list'));
    expect(list.getAllByTestId('entries-panel-line')).toHaveLength(2);
    expect(list.getByText('Rover')).toBeInTheDocument();
  });

  it('sticks to the bottom of the wizard scrollport instead of fixing to the viewport', () => {
    render(<EntriesPanel groups={groupsFor(1)} />);
    const bar = screen.getByTestId('entries-panel-bar');
    // jsdom lays nothing out; the rendered proof is wizardVisualQA's containment
    // assertion. This pins the positioning mode so a regression to `fixed`
    // (which escapes the main area and covers the sidebar at tablet widths)
    // cannot slip in silently.
    expect(bar).toHaveClass('sticky');
    expect(bar).not.toHaveClass('fixed');
    expect(
      document.documentElement.style.getPropertyValue('--registration-bottom-bar-height')
    ).toBe('');
  });
});

describe('EntriesPanel fee-line removal (payment step)', () => {
  it('keeps the remove control at the 44px touch-target floor', () => {
    render(paymentPanel({ onRemoveLine: vi.fn() }));
    expect(aside().getByRole('button', { name: 'Remove Container Level 0' })).toHaveClass(
      'min-h-11'
    );
  });

  it('asks before removing, naming the class', async () => {
    const onRemoveLine = vi.fn();
    const { user } = render(
      paymentPanel({ groups: groupsFor(2), feeCalculation: fees(2), onRemoveLine })
    );
    await user.click(aside().getByRole('button', { name: 'Remove Container Level 1' }));

    const dialog = await screen.findByRole('alertdialog');
    expect(
      within(dialog).getByText('Remove Container Level 1 from this entry?')
    ).toBeInTheDocument();
    // Nothing has left the entry yet.
    expect(onRemoveLine).not.toHaveBeenCalled();
  });

  it('leaves the line and the total unchanged when the confirmation is cancelled', async () => {
    const onRemoveLine = vi.fn();
    const { user } = render(
      paymentPanel({ groups: groupsFor(2), feeCalculation: fees(2), onRemoveLine })
    );
    const totalDue = () => aside().getByText('Total due').parentElement?.textContent;
    const totalBefore = totalDue();

    await user.click(aside().getByRole('button', { name: 'Remove Container Level 1' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    expect(onRemoveLine).not.toHaveBeenCalled();
    expect(aside().getAllByTestId('entries-panel-line')).toHaveLength(2);
    expect(totalDue()).toBe(totalBefore);
  });

  it('removes the line the button belongs to once the removal is confirmed', async () => {
    const onRemoveLine = vi.fn();
    const { user } = render(
      paymentPanel({ groups: groupsFor(2), feeCalculation: fees(2), onRemoveLine })
    );
    await user.click(aside().getByRole('button', { name: 'Remove Container Level 1' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Remove' }));

    // The SAME arguments the trash button used to pass straight through.
    expect(onRemoveLine).toHaveBeenCalledTimes(1);
    expect(onRemoveLine).toHaveBeenCalledWith('dog-1', 'class-1');
  });

  it('disables only the line currently being removed', () => {
    render(
      paymentPanel({
        groups: groupsFor(2),
        feeCalculation: fees(2),
        onRemoveLine: vi.fn(),
        removingLineKey: 'dog-1:class-0',
      })
    );
    expect(aside().getByRole('button', { name: 'Remove Container Level 0' })).toBeDisabled();
    expect(aside().getByRole('button', { name: 'Remove Container Level 1' })).toBeEnabled();
  });

  it('marks a wait-list class as not payable now', () => {
    render(
      paymentPanel({
        feeCalculation: fees(1, true),
        waitlistClassIds: new Set(['class-0']),
      })
    );
    expect(aside().getByText('(Waitlist request)')).toBeInTheDocument();
    expect(aside().getByText('No payment due')).toBeInTheDocument();
  });
});

/**
 * The phone bar and the Details block are the SAME numbers at two widths. A
 * headline that formats `amountDueCents` unconditionally disagrees with the
 * totals block the moment money is not a plain figure — waived, or a capacity
 * that has not resolved (Codex #2210 P2).
 */
describe('EntriesPanel bar headline agrees with the totals block', () => {
  function bar() {
    return within(screen.getByTestId('entries-panel-bar'));
  }

  it('quotes the waived payment method as waived, not as the full fee', () => {
    render(paymentPanel({ paymentMethod: 'waived' as PaymentMethod }));
    expect(bar().getByTestId('entries-panel-total')).toHaveTextContent('$0.00 (Free entry)');
    expect(bar().getByTestId('entries-panel-total')).not.toHaveTextContent('$30.00');
  });

  it('shows the availability placeholder rather than a figure while capacity is unread', () => {
    render(paymentPanel({ capacityReady: false }));
    expect(bar().getByTestId('entries-panel-total')).toHaveTextContent('Checking availability');
  });

  it('says "Not confirmed" in the bar when availability could not be read', () => {
    render(paymentPanel({ capacityReady: false, capacityUnavailable: true }));
    expect(bar().getByTestId('entries-panel-total')).toHaveTextContent('Not confirmed');
  });

  it('still shows entry fees in the bar before the payment step', () => {
    render(<EntriesPanel groups={groupsFor(1)} />);
    expect(bar().getByTestId('entries-panel-total')).toHaveTextContent('$30.00');
  });

  it('placeholders the pre-payment bar too while capacity is unread', () => {
    render(<EntriesPanel groups={groupsFor(1)} capacityReady={false} />);
    expect(bar().getByTestId('entries-panel-total')).toHaveTextContent('Checking availability');
  });
  it('reads $0.00, not a placeholder, when nothing is selected yet', () => {
    // Dog-selection step: availability is genuinely unread, but an empty cart
    // costs $0.00 no matter how it resolves. "Checking availability" against no
    // classes reads as though a number were being withheld (Codex #2210 P2).
    render(<EntriesPanel groups={groupsFor(0)} capacityReady={false} />);
    expect(bar().getByTestId('entries-panel-total')).toHaveTextContent('$0.00');
    expect(bar().getByTestId('entries-panel-total')).not.toHaveTextContent('Checking availability');
  });

  it('reads $0.00 on the payment step too when the entry is empty', () => {
    render(paymentPanel({ groups: groupsFor(0), feeCalculation: fees(0), capacityReady: false }));
    expect(bar().getByTestId('entries-panel-total')).toHaveTextContent('$0.00');
  });

  it('still placeholders once there IS a class whose availability is unread', () => {
    render(<EntriesPanel groups={groupsFor(1)} capacityReady={false} />);
    expect(bar().getByTestId('entries-panel-total')).toHaveTextContent('Checking availability');
  });
});

/**
 * The lines carry the server's per-line price (`entry_fee_cents`); Total due is
 * the client's computed total. Any gap between them (junior minimum fee, a
 * wait-list line, rounding, a stale line price) is named on its own row, so
 * Subtotal and Total due never disagree silently. MYK9-1822 removed the staff
 * override, so the row is a neutral "Adjustment", not a secretary's.
 */
describe('EntriesPanel reconciles the computed total with the lines', () => {
  const dollars = (text: string | null | undefined) =>
    Number((text ?? '').replace(/[^0-9.-]/g, ''));

  it('names a gap between the lines and the computed total as an Adjustment', () => {
    // Two $30 lines, but the computed total prices one class: $30.
    render(paymentPanel({ groups: groupsFor(2), feeCalculation: fees(1), paymentMethod: 'check' }));
    const panel = aside();

    const subtotal = panel.getByText('Subtotal').parentElement;
    const adjustment = panel.getByText('Adjustment').parentElement;
    const totalDue = panel.getByText('Total due').parentElement;
    expect(subtotal).toHaveTextContent('$60.00');
    expect(adjustment).toHaveTextContent('-$30.00');
    expect(totalDue).toHaveTextContent('$30.00');
    expect(
      dollars(subtotal?.lastElementChild?.textContent) +
        dollars(adjustment?.lastElementChild?.textContent)
    ).toBe(dollars(totalDue?.lastElementChild?.textContent));
    expect(panel.queryByText('Secretary adjustment')).not.toBeInTheDocument();
  });

  it('adds no Adjustment row when the lines equal the computed total', () => {
    render(paymentPanel({ groups: groupsFor(2), feeCalculation: fees(2), paymentMethod: 'check' }));
    const panel = aside();

    expect(panel.getByText('Entry fees').parentElement).toHaveTextContent('$60.00');
    expect(panel.getByText('Subtotal').parentElement).toHaveTextContent('$60.00');
    expect(panel.getByText('Total due').parentElement).toHaveTextContent('$60.00');
    expect(panel.queryByText('Adjustment')).not.toBeInTheDocument();
  });
});

describe('EntriesPanel — no money while the show timezone is unresolved (MYK9-642 N-F1)', () => {
  // The panel is mounted on every step except the Receipt. When the zone is
  // unknown the wizard passes `undefined` as the show, and `calculateTotalFees`
  // falls through to the $25-per-class default — a third value that is neither
  // the pre-entry nor the day-of tier — which was rendered right beside the
  // Payment step's own alert saying nothing is totalled until the zone is known.
  const feesFromDefaultTier = calculateTotalFees(
    ['dog-1'],
    [{ dogId: 'dog-1', trialId: 'trial-1', selectedClasses: [{ classId: 'class-0' }] }],
    [{ id: 'dog-1', name: 'Rover' }],
    [{ id: 'class-0', className: 'Class 0' }],
    undefined,
    new Set()
  );

  it('is the $25 default that is at stake — not a tier', () => {
    // Positive control for the two cases below: without this, "no dollar figure
    // rendered" could be true because there was never a figure to render.
    expect(feesFromDefaultTier.total).toBe(25);
  });

  it('renders no dollar figure anywhere while the zone is still being read', () => {
    render(
      paymentPanel({
        feeCalculation: feesFromDefaultTier,
        feeTier: { isReady: false, isUnavailable: false },
      })
    );

    expect(screen.queryByText(/\$\d/)).toBeNull();
    expect(screen.getAllByText('Checking fees').length).toBeGreaterThan(0);
    // The Total due row specifically: it computes its own string through
    // `formatAmountDue` and was the one money row the placeholder did not reach
    // (P-F2). Asserting the absence of the availability copy is what catches it
    // — `getAllByText('Checking fees')` above is satisfied by the other rows.
    expect(screen.queryByText('Checking availability')).toBeNull();
  });

  it('says the fees could not be worked out when the read FAILED', () => {
    render(
      paymentPanel({
        feeCalculation: feesFromDefaultTier,
        feeTier: { isReady: false, isUnavailable: true },
      })
    );

    expect(screen.queryByText(/\$\d/)).toBeNull();
    expect(screen.getAllByText('Not available').length).toBeGreaterThan(0);
    // Never the availability copy, in either of its two forms: that read is
    // fine, and it is the one with a retry affordance beside it. 'Not
    // confirmed' is what the Total due row printed before P-F2.
    expect(screen.queryByText('Checking availability')).toBeNull();
    expect(screen.queryByText('Not confirmed')).toBeNull();
  });

  it('renders the real tier once the zone resolves', () => {
    render(paymentPanel({ feeTier: { isReady: true, isUnavailable: false } }));

    // `fees()` prices at the show tier, $30 — the figure the server commits.
    expect(screen.getAllByText('$30.00').length).toBeGreaterThan(0);
    expect(screen.queryByText('Checking fees')).toBeNull();
  });

  it('still defers to the availability copy when BOTH reads are unresolved', () => {
    render(
      paymentPanel({ feeTier: { isReady: false, isUnavailable: false }, capacityReady: false })
    );

    expect(screen.queryByText(/\$\d/)).toBeNull();
    expect(screen.getAllByText('Checking availability').length).toBeGreaterThan(0);
  });
});

/** MYK9-3151: the phone bar says why the card total is more than the class fees. */
describe('EntriesPanel bar explains the fees next to the total', () => {
  function bar() {
    return within(screen.getByTestId('entries-panel-bar'));
  }

  it('labels the pre-payment amount as entry fees', () => {
    render(<EntriesPanel groups={groupsFor(2)} />);
    expect(bar().getByTestId('entries-panel-total')).toHaveTextContent(
      '2 classes · $60.00 entry fees'
    );
    expect(bar().queryByTestId('entries-panel-includes-fees')).not.toBeInTheDocument();
  });

  it('adds "Includes $4.20 in fees" on a card payment, equal to total less entry fees', () => {
    state.rates = { percent: 7, flatCents: 0, minCents: 0 };
    render(paymentPanel({ groups: groupsFor(2), feeCalculation: fees(2) }));
    expect(bar().getByTestId('entries-panel-total')).toHaveTextContent('2 classes · $64.20');
    expect(bar().getByTestId('entries-panel-includes-fees')).toHaveTextContent(
      'Includes $4.20 in fees'
    );
    expect(bar().getByTestId('entries-panel-total')).not.toHaveTextContent('entry fees');
  });

  it.each(['check', 'cash'] as const)('says entry fees, not "Includes", for %s', method => {
    render(paymentPanel({ groups: groupsFor(2), feeCalculation: fees(2), paymentMethod: method }));
    expect(bar().getByTestId('entries-panel-total')).toHaveTextContent('$60.00 entry fees');
    expect(bar().queryByTestId('entries-panel-includes-fees')).not.toBeInTheDocument();
  });

  it('adds nothing for a waived entry or while availability is unread', () => {
    render(paymentPanel({ paymentMethod: 'waived' as PaymentMethod }));
    expect(bar().queryByTestId('entries-panel-includes-fees')).not.toBeInTheDocument();
    expect(bar().getByTestId('entries-panel-total')).not.toHaveTextContent('entry fees');
  });

  it('adds nothing while availability is unread', () => {
    render(paymentPanel({ capacityReady: false }));
    expect(bar().queryByTestId('entries-panel-includes-fees')).not.toBeInTheDocument();
    expect(bar().getByTestId('entries-panel-total')).not.toHaveTextContent('entry fees');
  });
});
