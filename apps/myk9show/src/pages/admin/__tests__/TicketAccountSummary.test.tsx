import { fireEvent, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@/test/utils/testUtils';
import { TicketAccountSummary } from '../TicketAccountSummary';
import type { SupportTicket } from '@/features/support/supportTickets';

const lookup = vi.hoisted(() => ({
  result: { data: null as unknown, error: null as unknown },
  ownerIds: [] as string[],
}));

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: () => ({
      select: () => ({
        eq: (_column: string, value: string) => {
          lookup.ownerIds.push(value);
          return { maybeSingle: () => Promise.resolve(lookup.result) };
        },
      }),
    }),
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
      onAuthStateChange: vi
        .fn()
        .mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } }),
    },
  },
}));

vi.mock('@/features/support/personSummary/PersonSummary', () => ({
  PersonSummary: ({ personId, email }: { personId: string; email: string | null }) => (
    <div data-testid="person-summary">
      {personId}:{String(email)}
    </div>
  ),
}));

const ticket = { id: 't1', ownerId: 'u1' } as SupportTicket;

describe('TicketAccountSummary (MYK9-2399)', () => {
  beforeEach(() => {
    lookup.ownerIds = [];
    lookup.result = { data: { id: 'p1', email: 'pat@example.com' }, error: null };
  });

  it('reads nothing until opened, then shows the summary for the ticket owner', async () => {
    render(<TicketAccountSummary ticket={ticket} />);
    expect(lookup.ownerIds).toEqual([]);
    const toggle = screen.getByRole('button', { name: 'Show account summary' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);
    expect(await screen.findByTestId('person-summary')).toHaveTextContent('p1:pat@example.com');
    expect(lookup.ownerIds).toEqual(['u1']);
  });

  it('says so when the owner has no person record', async () => {
    lookup.result = { data: null, error: null };
    render(<TicketAccountSummary ticket={ticket} />);
    fireEvent.click(screen.getByRole('button', { name: 'Show account summary' }));
    expect(await screen.findByText(/no person record yet/)).toBeInTheDocument();
  });

  it('does not report "no person record" when the lookup fails', async () => {
    lookup.result = { data: null, error: { message: 'timeout' } };
    render(<TicketAccountSummary ticket={ticket} />);
    fireEvent.click(screen.getByRole('button', { name: 'Show account summary' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/not the same as having none/);
    expect(screen.queryByText(/no person record yet/)).not.toBeInTheDocument();
  });

  it('reads the owner again on reopening and hides the summary when that read fails', async () => {
    render(<TicketAccountSummary ticket={ticket} />);
    fireEvent.click(screen.getByRole('button', { name: 'Show account summary' }));
    expect(await screen.findByTestId('person-summary')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Hide account summary' }));
    lookup.result = { data: null, error: { message: 'timeout' } };
    fireEvent.click(screen.getByRole('button', { name: 'Show account summary' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.queryByTestId('person-summary')).not.toBeInTheDocument();
    expect(lookup.ownerIds).toEqual(['u1', 'u1']);
  });
});
