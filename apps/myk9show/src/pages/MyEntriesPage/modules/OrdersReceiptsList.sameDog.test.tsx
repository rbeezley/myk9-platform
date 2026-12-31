/**
 * MYK9-3880: two orders for one dog in the same class in two trials read as the
 * same button, on screen and to a screen reader.
 */
import { describe, it, expect, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { day, makeClass, makeRow, toOrders } from '@/test/fixtures/myShowsFixtures';
import { OrdersReceiptsList, type OrdersPickerMode } from './OrdersReceiptsList';
import type { EntryClass, MyEntry } from './my-entries-types';

function willow(id: string, submittedAt: string, cls: Partial<EntryClass> = {}): MyEntry {
  return makeRow({
    id,
    registrationId: `reg-${id}`,
    dogId: 'dog-willow',
    dogName: 'Willow',
    submittedAt: new Date(submittedAt),
    classes: [makeClass({ id: `c-${id}`, name: 'Interior Novice A', ...cls })],
  });
}

function names(orders: MyEntry[], mode: OrdersPickerMode): string[] {
  const { unmount } = render(<OrdersReceiptsList orders={orders} mode={mode} onSelect={vi.fn()} />);
  const found = screen.getAllByRole('button').map(b => b.getAttribute('aria-label') ?? '');
  unmount();
  return found;
}

describe('OrdersReceiptsList: same dog, same class', () => {
  it.each(['edit', 'receipt'] as const)('names the trial and its date (%s)', mode => {
    const orders = toOrders([
      willow('a', '2026-09-12T15:00:00Z'),
      willow('b', '2026-09-12T15:00:00Z', { trialName: 'Trial 2', trialNumber: 'Trial 2' }),
    ]);
    render(<OrdersReceiptsList orders={orders} mode={mode} onSelect={vi.fn()} />);

    expect(
      screen.getByRole('button', { name: /Interior Novice A · Sat, Oct 24 · Trial 1/ })
    ).toHaveTextContent('Interior Novice A · Sat, Oct 24 · Trial 1');
    expect(
      screen.getByRole('button', { name: /Interior Novice A · Sat, Oct 24 · Trial 2/ })
    ).toHaveTextContent('Interior Novice A · Sat, Oct 24 · Trial 2');
  });

  it('adds the time when two orders match on everything else', () => {
    const [first, second] = names(
      toOrders([willow('a', '2026-09-12T15:00:00Z'), willow('b', '2026-09-12T18:30:00Z')]),
      'edit'
    );

    expect(first).not.toBe(second);
    expect(first).toMatch(/entered Sep 12, 2026, \d{1,2}:00 (AM|PM)/);
  });

  it('numbers orders that even the time cannot tell apart', () => {
    const [first, second] = names(
      toOrders([willow('a', '2026-09-12T15:00:00Z'), willow('b', '2026-09-12T15:00:00Z')]),
      'receipt'
    );

    expect(first).toMatch(/\(1 of 2\)/);
    expect(second).toMatch(/\(2 of 2\)/);
  });

  it('says which dog runs which class when an order has two dogs', () => {
    const [order] = toOrders([
      willow('a', '2026-09-12T15:00:00Z'),
      makeRow({
        id: 'r',
        registrationId: 'reg-a',
        dogId: 'dog-ranger',
        dogName: 'Ranger',
        classes: [makeClass({ id: 'c-r', name: 'Vehicle Novice A', trialDate: day('2026-10-25') })],
      }),
    ]);
    const [name] = names([order], 'edit');

    expect(name).toContain('Willow: Interior Novice A · Sat, Oct 24 · Trial 1');
    expect(name).toContain('Ranger: Vehicle Novice A · Sun, Oct 25 · Trial 1');
  });
});
