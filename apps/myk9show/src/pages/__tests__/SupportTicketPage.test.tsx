import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { onlineManager } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@/test/utils/testUtils';
import SupportTicketPage from '../SupportTicketPage';
import type { SupportTicket } from '@/features/support/supportTickets';

const listSupportTickets = vi.hoisted(() => vi.fn());

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({ user: { id: 'owner-1' } }),
}));

vi.mock('@/features/support/supportTickets', async importOriginal => ({
  ...(await importOriginal<typeof import('@/features/support/supportTickets')>()),
  listSupportTickets,
}));

vi.mock('@/features/support/SupportTicketThread', () => ({
  SupportTicketThread: ({
    ticketId,
    currentUserId,
  }: {
    ticketId: string;
    currentUserId: string;
  }) => (
    <div data-testid="support-thread">
      {ticketId}:{currentUserId}
    </div>
  ),
}));

function makeTicket(): SupportTicket {
  return {
    id: 'ticket-1',
    ownerId: 'owner-1',
    subject: 'How do I update my entry?',
    status: 'waiting',
    isShowDayPriority: false,
    showId: null,
    createdAt: '2026-07-05T12:00:00.000Z',
    updatedAt: '2026-07-05T12:05:00.000Z',
    diagnostics: {
      user: { authUserId: 'owner-1', databaseUserId: null, role: 'exhibitor' },
      route: '/exhibitor/entries',
      context: { showId: null, trialId: null, entryId: null },
      app: { version: '1.0.0', capturedAt: '2026-07-05T12:00:00.000Z' },
      connectivity: {
        online: true,
        replication: {
          status: null,
          lastSyncAt: null,
          queueSize: null,
          conflictCount: null,
          errorCount: null,
          watermark: null,
        },
      },
      clientErrors: [],
    },
  };
}

const ROUTE = '/support?ticketId=ticket-1';

describe('SupportTicketPage', () => {
  beforeEach(() => {
    listSupportTickets.mockReset().mockResolvedValue([makeTicket()]);
  });

  afterEach(() => {
    onlineManager.setOnline(true);
  });

  it('renders the support ticket thread from the notification URL', async () => {
    render(<SupportTicketPage />, { initialRoute: ROUTE });

    expect(await screen.findByTestId('support-thread')).toHaveTextContent('ticket-1:owner-1');
    expect(screen.getAllByRole('heading', { name: 'Support' })).toHaveLength(2);
    expect(screen.getByText('How do I update my entry?')).toBeInTheDocument();
  });

  it('says not found only after a successful read without the ticket', async () => {
    listSupportTickets.mockResolvedValue([]);
    render(<SupportTicketPage />, { initialRoute: ROUTE });

    expect(await screen.findByText('Ticket not found')).toBeInTheDocument();
  });

  it('reads again before saying not found, so a list older than the ticket is not trusted', async () => {
    listSupportTickets.mockResolvedValueOnce([]);
    render(<SupportTicketPage />, { initialRoute: ROUTE });

    expect(await screen.findByTestId('support-thread')).toBeInTheDocument();
    expect(listSupportTickets).toHaveBeenCalledTimes(2);
  });

  it('offers a retry, without the raw error or "not found", when the read fails', async () => {
    listSupportTickets.mockRejectedValueOnce(new Error('JWT expired (PGRST301)'));
    render(<SupportTicketPage />, { initialRoute: ROUTE });

    const retry = await screen.findByRole('button', { name: 'Try Again' });
    expect(screen.getByText("We couldn't load your ticket.")).toBeInTheDocument();
    expect(screen.queryByText(/PGRST301/)).not.toBeInTheDocument();
    expect(screen.queryByText('Ticket not found')).not.toBeInTheDocument();

    fireEvent.click(retry);

    expect(await screen.findByTestId('support-thread')).toBeInTheDocument();
  });

  it('shows could not load, not "not found", when the read is paused offline', async () => {
    onlineManager.setOnline(false);
    render(<SupportTicketPage />, { initialRoute: ROUTE });

    expect(await screen.findByText("We couldn't load your ticket.")).toBeInTheDocument();
    expect(screen.queryByText('Ticket not found')).not.toBeInTheDocument();
    expect(listSupportTickets).not.toHaveBeenCalled();
  });
});
