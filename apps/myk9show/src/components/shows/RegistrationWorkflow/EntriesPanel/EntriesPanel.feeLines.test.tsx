/**
 * MYK9-3108: the Payment step shows the fee as two plain lines, "myK9Show fee"
 * and "Card processing", on BOTH the desktop panel and the phone bar's Details,
 * and the lines plus the entry fees equal the total the charge uses.
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@/test/utils/testUtils';
import { EntriesPanel } from './EntriesPanel';
import {
  groupCartByDogAndDay,
  type PanelClass,
  type PanelDog,
  type PanelTrial,
} from './EntriesPanel.helpers';
import { calculateTotalFees } from '../PaymentStep/utils';
import { calculatePlatformFeeCents, type PlatformFeeRates } from '@/store/cartStore.helpers';
import { splitPlatformFee } from '@/features/payments/platformFeeSplit';
import type { CartItemWithDetails } from '@/store/cartStore';

const RATES: PlatformFeeRates = { percent: 7, flatCents: 0, minCents: 0 };

vi.mock('@/hooks/queries/usePlatformFeeRates', () => ({
  usePlatformFeeRates: () => ({ percent: 7, flatCents: 0, minCents: 0 }),
}));

const CLASS_COUNT = 6;
const dogs = new Map<string, PanelDog>([
  ['dog-1', { id: 'dog-1', name: 'Ridgeside Rover', callName: 'Rover' }],
]);
const trials = new Map<string, PanelTrial>([
  ['trial-1', { id: 'trial-1', name: 'Trial 1', trialDate: '2026-08-01' }],
]);
const classes = new Map<string, PanelClass>(
  Array.from({ length: CLASS_COUNT }, (_, index) => [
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
const items: CartItemWithDetails[] = Array.from({ length: CLASS_COUNT }, (_, index) => ({
  id: `item-${index}`,
  cart_id: 'cart-1',
  dog_id: 'dog-1',
  class_id: `class-${index}`,
  handler_id: null,
  handler_name: null,
  entry_fee_cents: 3000,
  jump_height: null,
  special_requests: null,
  junior_fee_declared: false,
  created_at: '2026-06-28T00:00:00.000Z',
}));

function money(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

function buildFeeCalculation() {
  const feeClasses = Array.from({ length: CLASS_COUNT }, (_, index) => ({
    id: `class-${index}`,
    className: `Class ${index}`,
    entryFee: 30,
  }));
  const feeCalculation = calculateTotalFees(
    ['dog-1'],
    [
      {
        dogId: 'dog-1',
        trialId: 'trial-1',
        selectedClasses: feeClasses.map(c => ({ classId: c.id })),
      },
    ],
    [{ id: 'dog-1', name: 'Rover' }],
    feeClasses,
    undefined,
    undefined,
    new Set<string>()
  );
  return feeCalculation;
}

function panelFor(variant: 'default' | 'payment') {
  return (
    <EntriesPanel
      groups={groupCartByDogAndDay(items, dogs, classes, trials, ['dog-1'])}
      variant={variant}
      paymentMethod="credit_card"
      feeCalculation={buildFeeCalculation()}
    />
  );
}

function renderCardPayment() {
  return render(panelFor('payment'));
}

/** The amount printed on the same row as `label`. */
function amountOn(scope: ReturnType<typeof within>, label: string): string {
  const row = scope.getByText(label).parentElement;
  return row?.lastElementChild?.textContent ?? '';
}

describe('EntriesPanel fee lines (MYK9-3108)', () => {
  const entryFeeCents = CLASS_COUNT * 3000;
  const feeCents = calculatePlatformFeeCents(entryFeeCents, RATES);
  const split = splitPlatformFee(entryFeeCents, RATES);

  it('shows two exact lines on the desktop panel that add up to the total due', () => {
    renderCardPayment();
    const aside = within(screen.getByTestId('entries-panel'));

    expect(aside.queryByText(/Service fee/)).not.toBeInTheDocument();
    expect(aside.queryByText(/about \$/)).not.toBeInTheDocument();
    expect(amountOn(aside, 'myK9Show fee')).toBe(money(split.platformShareCents));
    expect(amountOn(aside, 'Card processing')).toBe(money(split.cardProcessingCents));
    expect(split.platformShareCents + split.cardProcessingCents).toBe(feeCents);
    expect(amountOn(aside, 'Total due')).toBe(money(entryFeeCents + feeCents));
  });

  it('shows the same two lines in the phone bar details', async () => {
    renderCardPayment();
    const bar = within(screen.getByTestId('entries-panel-bar'));
    // MYK9-3176: on the payment step the itemized review is open on arrival, and named for what it is.
    expect(bar.getByTestId('entries-panel-details')).toHaveTextContent('Review and pay');
    const details = within(screen.getByTestId('entries-panel-details-list'));

    expect(amountOn(details, 'myK9Show fee')).toBe(money(split.platformShareCents));
    expect(amountOn(details, 'Card processing')).toBe(money(split.cardProcessingCents));
    expect(amountOn(details, 'Total due')).toBe(money(entryFeeCents + feeCents));
    expect(bar.getByTestId('entries-panel-total')).toHaveTextContent(
      money(entryFeeCents + feeCents)
    );
  });

  it('keeps a toggle on the step kind it was made on (MYK9-3176)', () => {
    const { rerender } = render(panelFor('default'));
    const bar = () => within(screen.getByTestId('entries-panel-bar'));
    const toggle = () => bar().getByTestId('entries-panel-details');
    const listShown = () => screen.queryByTestId('entries-panel-details-list') !== null;

    expect(listShown()).toBe(false);
    fireEvent.click(toggle());
    expect(listShown()).toBe(true);
    fireEvent.click(toggle());
    expect(listShown()).toBe(false);

    // A toggle made on an earlier step does not collapse the review on arrival.
    rerender(panelFor('payment'));
    expect(listShown()).toBe(true);

    // Collapse on payment, go Back, return: open again on arrival.
    fireEvent.click(toggle());
    expect(listShown()).toBe(false);
    rerender(panelFor('default'));
    expect(listShown()).toBe(false);
    rerender(panelFor('payment'));
    expect(listShown()).toBe(true);

    // Opened on an earlier step, then on to Payment and Back: the drawer does not stay stuck open.
    rerender(panelFor('default'));
    fireEvent.click(toggle());
    expect(listShown()).toBe(true);
    rerender(panelFor('payment'));
    rerender(panelFor('default'));
    expect(listShown()).toBe(false);
  });
});
