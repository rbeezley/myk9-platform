/**
 * MYK9-3247: Accept and Reject say exactly which entries they act on and whose form it is, and the
 * payment line says it covers the whole form. The visible words stay short; the accessible names
 * carry the scope.
 */
import { describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { EntryStatus } from '@/types/show-registration-types';
import { EntryFormChecklist } from '../EntryFormChecklist';
import type { FormChecklist } from '../formChecklist';

const payment = {
  openFullPayment: vi.fn(),
  openPartialPayment: vi.fn(),
  askMarkPaidOnline: vi.fn(),
};

function reviewChecklist(count: number): FormChecklist {
  const entries = [
    { id: 'e1', dogName: 'Ranger', where: 'Trial 1 · Interior Advanced' },
    { id: 'e2', dogName: 'Juni', where: 'Trial 1 · Buried Excellent' },
    { id: 'e3', dogName: 'Maple', where: 'Trial 2 · Container Advanced' },
  ].slice(0, count);
  return {
    items: [
      {
        kind: 'review',
        id: 'review',
        title: `${count} ${count === 1 ? 'entry needs' : 'entries need'} review`,
        detail: '',
        entryIds: entries.map(entry => entry.id),
        entries,
      },
    ],
    done: [],
  } as unknown as FormChecklist;
}

describe('EntryFormChecklist review scope', () => {
  it('names the entries, their classes and the form, and acts on exactly those entries', async () => {
    const onBulkStatusChange = vi.fn();
    const { user } = render(
      <EntryFormChecklist
        checklist={reviewChecklist(3)}
        onBulkStatusChange={onBulkStatusChange}
        onOpenArmbandDialog={vi.fn()}
        formName="Mary Smith"
        formEntryCount={11}
        payment={payment}
      />
    );

    const region = screen.getByRole('region', { name: 'To finish this form' });
    expect(within(region).getByText("for Mary Smith's form only")).toBeInTheDocument();
    expect(within(region).getByText('Ranger')).toBeInTheDocument();
    expect(within(region).getByText(/Trial 1 · Interior Advanced/)).toBeInTheDocument();
    expect(within(region).getByText(/Trial 2 · Container Advanced/)).toBeInTheDocument();

    const accept = within(region).getByRole('button', {
      name: "Accept these 3 entries on Mary Smith's form",
    });
    expect(accept).toHaveTextContent('Accept these 3');
    await user.click(accept);
    expect(onBulkStatusChange).toHaveBeenLastCalledWith(['e1', 'e2', 'e3'], EntryStatus.ACCEPTED);

    const reject = within(region).getByRole('button', {
      name: "Reject these 3 entries on Mary Smith's form",
    });
    expect(reject).toHaveTextContent('Reject these 3');
    await user.click(reject);
    expect(onBulkStatusChange).toHaveBeenLastCalledWith(['e1', 'e2', 'e3'], EntryStatus.REJECTED);
  });

  it('says "this entry" for one entry and falls back to "this form" without a name', () => {
    render(
      <EntryFormChecklist
        checklist={reviewChecklist(1)}
        onBulkStatusChange={vi.fn()}
        onOpenArmbandDialog={vi.fn()}
        payment={payment}
      />
    );
    expect(screen.getByText('for this form only')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Accept this entry on this form' })
    ).toHaveTextContent('Accept this entry');
    expect(screen.getByRole('button', { name: 'Reject this entry on this form' })).toBeVisible();
  });

  it('labels the payment line as covering the whole form', () => {
    render(
      <EntryFormChecklist
        checklist={
          {
            items: [
              {
                kind: 'payment',
                id: 'payment',
                title: '$90 due · $180 paid',
                detail: 'Record the payment below when it arrives.',
                canRecord: true,
              },
            ],
            done: [],
          } as unknown as FormChecklist
        }
        onBulkStatusChange={vi.fn()}
        onOpenArmbandDialog={vi.fn()}
        formName="Mary Smith"
        formEntryCount={11}
        payment={payment}
      />
    );
    expect(
      screen.getByText('Payment for this form (all 11 entries, not one dog or trial)')
    ).toBeInTheDocument();
  });
});
