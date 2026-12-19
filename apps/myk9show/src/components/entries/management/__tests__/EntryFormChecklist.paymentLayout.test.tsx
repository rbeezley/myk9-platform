/**
 * MYK9-3247: the payment line is one column at every width. A container-width split (40rem) made
 * the amount sentence wrap into five lines at a pane of about 660px, so only the other items keep
 * the side-by-side split.
 */
import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { EntryFormChecklist } from '../EntryFormChecklist';
import type { FormChecklist } from '../formChecklist';

const payment = {
  openFullPayment: vi.fn(),
  openPartialPayment: vi.fn(),
  askMarkPaidOnline: vi.fn(),
};

const SPLIT = '[@container(min-width:40rem)]';

describe('EntryFormChecklist payment layout', () => {
  it('keeps the payment line stacked and its buttons on their own wrapping line', () => {
    render(
      <EntryFormChecklist
        checklist={
          {
            items: [
              {
                kind: 'payment',
                id: 'payment',
                title: '$180 paid, $90 still due',
                detail: 'Record what was received.',
                canRecord: true,
              },
            ],
            done: [],
          } as unknown as FormChecklist
        }
        onBulkStatusChange={vi.fn()}
        onOpenArmbandDialog={vi.fn()}
        payment={payment}
      />
    );
    const row = screen.getByText('$180 paid, $90 still due').closest('li');
    expect(row?.className).not.toContain(SPLIT);
    const actions = screen.getByRole('button', { name: 'Record cash payment' }).parentElement;
    expect(actions?.className).toContain('flex-wrap');
    expect(actions?.className).not.toContain(SPLIT);
  });

  it('still splits other items side by side at 40rem', () => {
    render(
      <EntryFormChecklist
        checklist={
          {
            items: [
              {
                kind: 'armband',
                id: 'armband-1',
                title: 'Bean needs an armband',
                detail: '',
                entry: { dogName: 'Bean' },
              },
            ],
            done: [],
          } as unknown as FormChecklist
        }
        onBulkStatusChange={vi.fn()}
        onOpenArmbandDialog={vi.fn()}
        payment={payment}
      />
    );
    expect(screen.getByText('Bean needs an armband').closest('li')?.className).toContain(SPLIT);
  });
});
