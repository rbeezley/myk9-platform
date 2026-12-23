import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { render } from '@/test/utils/testUtils';
import { TicketAccountSummary } from '../TicketAccountSummary';
import type { SupportTicket } from '@/features/support/supportTickets';

vi.mock('@/features/support/personSummary/PersonSummary', () => ({
  PersonSummary: ({ personId, email }: { personId: string; email: string | null }) => (
    <div data-testid="person-summary">
      {personId}:{String(email)}
    </div>
  ),
}));

const ticket = (overrides: Partial<SupportTicket> = {}) =>
  ({ id: 't1', ownerId: 'u1', ...overrides }) as SupportTicket;

describe('TicketAccountSummary (MYK9-2399)', () => {
  it('opens the existing person summary for the ticket owner on request', () => {
    render(
      <TicketAccountSummary
        ticket={ticket({ ownerPersonId: 'p1', ownerEmail: 'pat@example.com' })}
      />
    );
    expect(screen.queryByTestId('person-summary')).not.toBeInTheDocument();
    const toggle = screen.getByRole('button', { name: 'Show account summary' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);
    expect(screen.getByTestId('person-summary')).toHaveTextContent('p1:pat@example.com');
    fireEvent.click(screen.getByRole('button', { name: 'Hide account summary' }));
    expect(screen.queryByTestId('person-summary')).not.toBeInTheDocument();
  });

  it('says so when the owner has no person record', () => {
    render(<TicketAccountSummary ticket={ticket()} />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByText(/no person record yet/)).toBeInTheDocument();
  });
});
