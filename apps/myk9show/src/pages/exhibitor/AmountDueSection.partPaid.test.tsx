import { describe, expect, it } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import { AmountDueSection } from './AmountDueSection';
import {
  mapEntryRowToBalanceSource,
  summarizeEntryBalancesFromSource,
  type EntryBalanceRawRow,
} from '@/features/payments/entryBalanceSummary';

/** Three $30 classes on one form per show; `dueByShow` is what each form still owes. */
function renderCard(dueByShow: Record<string, number>) {
  const rows = Object.entries(dueByShow).flatMap(([name, due]) =>
    ['a', 'b', 'c'].map((id): EntryBalanceRawRow => ({
      id: `${name}-${id}`,
      show_id: name,
      registration_id: `form-${name}`,
      registration: { payment_status: 'pending', form_due_cents: due, payer_owns_dog: true },
      entry_fee: 30,
      payment_status: 'pending',
      payment_method: 'online',
      entry_status: 'confirmed',
      show: { id: name, name, start_date: '2099-12-20' },
    }))
  );
  const summary = summarizeEntryBalancesFromSource(
    rows.map(mapEntryRowToBalanceSource),
    'confirmed'
  );
  render(<AmountDueSection summary={summary} isLoading={false} isError={false} />);
}

describe('My Payments on a part-paid form (MYK9-3760)', () => {
  it('shows what is left and links a cart for exactly that', () => {
    renderCard({ Spring: 3000 });

    expect(screen.getByText('$30.00')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Finish payment' })).toHaveAttribute(
      'href',
      '/cart?showId=Spring&entryIds=Spring-a'
    );
  });

  it('sends the exhibitor to the secretary when no classes add up to the balance', () => {
    renderCard({ Spring: 4000 });

    expect(screen.getByText('$40.00')).toBeInTheDocument();
    expect(screen.getByText('Contact the show secretary to pay.')).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('keeps the pay link of another show beside one that needs the secretary', () => {
    renderCard({ Spring: 4000, Winter: 6000 });

    expect(screen.getByText('$100.00')).toBeInTheDocument();
    expect(screen.getByText('$40.00 due. Contact the show secretary to pay.')).toBeInTheDocument();
    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'Pay $60.00' })).toHaveAttribute(
      'href',
      '/cart?showId=Winter&entryIds=Winter-a%2CWinter-b'
    );
  });
});
