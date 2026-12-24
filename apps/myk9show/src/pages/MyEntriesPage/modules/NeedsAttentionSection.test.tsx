import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@/test/utils/testUtils';
import { PaymentStatus } from '@/types/show-registration-types';
import { NeedsAttentionSection } from './NeedsAttentionSection';
import { buildAttentionPayments } from './needsAttention';
import type { MyEntry } from './my-entries-types';

const NOW = new Date('2026-12-20T12:00:00Z');

function order(over: Partial<MyEntry> & { id: string; showId: string; showName: string }): MyEntry {
  return {
    registrationId: `r-${over.id}`,
    dogId: `dog-${over.id}`,
    dogName: over.dogName ?? 'Scout',
    showDate: new Date('2027-01-10T15:00:00Z'),
    showEndDate: new Date('2027-01-11T15:00:00Z'),
    totalFee: 30,
    paymentStatus: PaymentStatus.PENDING,
    paymentMethod: 'online',
    dogs: [],
    classes: [],
    balance: {
      onlineDueCents: 3000,
      dueEntryIds: [`c-${over.id}`],
      paymentEntryIds: [`c-${over.id}`],
    },
    ...over,
  } as unknown as MyEntry;
}

describe('buildAttentionPayments (MYK9-3294)', () => {
  it('lists each show that owes, soonest first, from confirmed reads only', () => {
    const later = order({ id: 'b', showId: 'show-b', showName: 'Later Show' });
    const sooner = order({
      id: 'a',
      showId: 'show-a',
      showName: 'Sooner Show',
      showDate: new Date('2026-12-28T15:00:00Z'),
    });
    expect(buildAttentionPayments([later, sooner], NOW, 'confirmed').map(i => i.showId)).toEqual([
      'show-a',
      'show-b',
    ]);
    expect(buildAttentionPayments([later, sooner], NOW, 'replica-offline')).toEqual([]);
  });
});

describe('NeedsAttentionSection (MYK9-3294)', () => {
  it('offers one Finish paying per owing show, naming the show and amount', () => {
    render(
      <NeedsAttentionSection
        orders={[order({ id: 'a', showId: 'show-a', showName: 'Flint Hills Trial' })]}
        now={NOW}
        source="confirmed"
      />
    );
    const section = screen.getByRole('region', { name: 'Needs your attention' });
    expect(within(section).getByText('Flint Hills Trial', { exact: false })).toBeInTheDocument();
    expect(within(section).getByText(/\$30\.00 in entry fees due/)).toBeInTheDocument();
    const pay = within(section).getByRole('link', { name: 'Finish paying for Flint Hills Trial' });
    expect(pay).toHaveAttribute('href', '/cart?showId=show-a&entryIds=c-a');
  });

  it('renders nothing, and no all-clear, when nothing is owed or money is unconfirmed', () => {
    const { container, rerender } = render(
      <NeedsAttentionSection orders={[]} now={NOW} source="confirmed" />
    );
    expect(container).toBeEmptyDOMElement();
    rerender(
      <NeedsAttentionSection
        orders={[order({ id: 'a', showId: 'show-a', showName: 'Flint' })]}
        now={NOW}
        source="replica-offline"
      />
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('draws every item white with an amber outline, the first with the filled button (MYK9-3433)', () => {
    render(
      <NeedsAttentionSection
        orders={[
          order({
            id: 'a',
            showId: 'show-a',
            showName: 'Sooner Show',
            showDate: new Date('2026-12-28T15:00:00Z'),
          }),
          order({ id: 'b', showId: 'show-b', showName: 'Later Show' }),
        ]}
        now={NOW}
        source="confirmed"
      />
    );
    const items = screen.getAllByTestId('attention-payment');
    for (const item of items) {
      expect(item).toHaveClass('bg-card', 'border-warning/60');
      expect(item.className).not.toMatch(/bg-warning|bg-success/);
    }
    expect(screen.getByRole('link', { name: 'Finish paying for Sooner Show' })).toHaveClass(
      'bg-primary'
    );
    expect(screen.getByRole('link', { name: 'Finish paying for Later Show' })).not.toHaveClass(
      'bg-primary'
    );
  });
});
