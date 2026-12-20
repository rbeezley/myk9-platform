/**
 * CartItemCard presentation tests.
 *
 * Covers the impeccable p17 fixes: 44px touch floor on the Remove action and
 * the in-progress (isRemoving) feedback. Behavior/cart-math is untouched here.
 */

import { describe, it, expect, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { CartItemCard } from './CartItemCard';
import type { CartItemWithDetails } from '@/store/cartStore';

// Minimal presentational fixture — CartItemCard only reads these fields.
const baseItem = {
  id: 'item-1',
  entry_fee_cents: 4500,
  jump_height: null,
  special_requests: null,
  dog: { id: 'dog-1', name: 'Willow Reg', call_name: 'Willow', breed: 'Border Collie' },
  class: { id: 'class-1', name: 'Novice A', level: 'Novice', trial_id: 'trial-1' },
  handler: { id: 'h-1', first_name: 'Pat', last_name: 'Jones' },
} as unknown as CartItemWithDetails;

describe('CartItemCard', () => {
  it('renders the entry fee formatted as currency', () => {
    render(<CartItemCard item={baseItem} onRemove={vi.fn()} />);
    expect(screen.getByText('$45.00')).toBeInTheDocument();
  });

  it('Remove button meets the 44px touch floor', () => {
    render(<CartItemCard item={baseItem} onRemove={vi.fn()} />);
    const removeBtn = screen.getByRole('button', { name: /remove/i });
    expect(removeBtn.className).toContain('min-h-[44px]');
  });

  it('shows in-progress feedback and disables while removing', () => {
    render(<CartItemCard item={baseItem} onRemove={vi.fn()} isRemoving />);
    const btn = screen.getByRole('button', { name: /removing/i });
    expect(btn).toBeDisabled();
  });

  // MYK9-122: a full class must not render a client-derived amount as settled.
  it('renders a waitlist line with a pending amount, not as its entry fee', () => {
    render(<CartItemCard item={baseItem} onRemove={vi.fn()} fulfillment="waitlist" />);

    expect(screen.getByText('Waitlist request')).toBeInTheDocument();
    expect(screen.queryByText('$0.00')).not.toBeInTheDocument();
    expect(screen.getByText('Amount confirmed at submission')).toBeInTheDocument();
    expect(screen.getByText('Pending')).toBeInTheDocument();
    expect(
      screen.getByText(/availability is confirmed before any payment is requested/i)
    ).toBeInTheDocument();
  });

  it('renders a blocked line with the action that unblocks checkout', () => {
    render(<CartItemCard item={baseItem} onRemove={vi.fn()} fulfillment="blocked" />);

    expect(screen.getByText('Class full')).toBeInTheDocument();
    expect(screen.getByText('Cannot be paid')).toBeInTheDocument();
    expect(screen.getByText(/remove it to continue to payment/i)).toBeInTheDocument();
  });

  // MYK9-753: a class can be full on its judge's day only; the line
  // says which day, and says it as "right now" because payment re-checks.
  it('names the full judge day on a blocked line', () => {
    render(
      <CartItemCard
        item={baseItem}
        onRemove={vi.fn()}
        fulfillment="blocked"
        fullReason={{ kind: 'judge-day', judgeId: 'alma', showDate: '2026-10-10' }}
        judgeNameById={new Map([['alma', 'Alma Judge']])}
      />
    );

    expect(screen.getByText('Judge day full')).toBeInTheDocument();
    expect(
      screen.getByText(
        /Alma Judge's judging day on Saturday, Oct 10 has no spots left right now\. This class is not accepting waitlist entries\./
      )
    ).toBeInTheDocument();
  });

  it('still renders an ordinary payable line by default', () => {
    render(<CartItemCard item={baseItem} onRemove={vi.fn()} />);

    expect(screen.getByText('$45.00')).toBeInTheDocument();
    expect(screen.queryByText('Waitlist request')).not.toBeInTheDocument();
  });

  // MYK9-2672: the typed handler name is what the exhibitor reviews, not a stale joined person.
  it('shows the typed handler name over the joined person', () => {
    const typed = { ...baseItem, handler_name: 'Johnny Smith' };
    render(<CartItemCard item={typed as unknown as CartItemWithDetails} onRemove={vi.fn()} />);
    expect(screen.getByText('Handler: Johnny Smith')).toBeInTheDocument();
    expect(screen.queryByText('Handler: Pat Jones')).not.toBeInTheDocument();
  });

  it('falls back to the joined person for a cart saved before handler names', () => {
    render(<CartItemCard item={baseItem} onRemove={vi.fn()} />);
    expect(screen.getByText('Handler: Pat Jones')).toBeInTheDocument();
  });

  // MYK9-3292: two lines for one dog and class differ only by trial, so the trial is on the line
  // and in Remove's accessible name, and the call name is never truncated.
  it('shows the trial label and names the line on Remove', () => {
    render(<CartItemCard item={baseItem} onRemove={vi.fn()} trialLabel="Sun Jan 17 · Sunday T1" />);
    expect(screen.getByText('Sun Jan 17 · Sunday T1')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Remove Willow, Novice A, Sun Jan 17 · Sunday T1' })
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Willow' }).className).not.toContain('truncate');
  });

  it('names the line on Remove without a trial label', () => {
    render(<CartItemCard item={baseItem} onRemove={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Remove Willow, Novice A' })).toBeInTheDocument();
  });
});
